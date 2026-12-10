/*
 * The page: holds the plan being edited, draws the task rows, reruns the
 * schedule after every change and redraws the chart, the table, the checks
 * and the export. Everything on screen is built with DOM methods and
 * textContent, never innerHTML, because pasted rows are untrusted text.
 *
 * The task rows are rebuilt only after structural changes (a task added,
 * moved or removed, an import). Typing in a field updates the plan in
 * place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A sample, whether picked, linked to or shown on a first visit, is
 * never saved by itself: the saved plan stays as it was until the sample is
 * changed, and then it's kept as a backup and on the Undo list. A template
 * and pasted rows are the user's own work from the start, so they're saved
 * at once. Anything that throws tasks away can be undone with the Undo
 * button.
 *
 * The plan belongs to the project chosen in the project bar
 * (../shared/workspace.js). A copy opened from a share link is shown the
 * way a sample is: on screen, not saved until it's changed.
 */
(function () {
  "use strict";

  const G = window.Gantt;
  const W = window.AvinashWorkspace || null;
  const $ = (id) => document.getElementById(id);
  const SVG_NS = "http://www.w3.org/2000/svg";
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "website-relaunch";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    exampleSaved: "This is an example, so you can see how it works. Your own plan is still saved in this browser.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "The plan saved in this project couldn't be read, so this starts with an empty plan.",
  };

  let plan = G.blankPlan();
  let result = G.schedule(plan);
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;   // a sample is on screen and hasn't been changed
  let sharedCopy = false;      // that sample is a copy opened from a share link
  let keptNote = false;        // the next message should say the earlier plan was kept
  let bar = null;              // the project bar, when this browser lets the page save
  const storage = G.openStorage(window);
  const undoStack = [];

  // ---------------------------------------------------------------------------
  // Toolbar

  $("sample").append(
    h("optgroup", { label: "Examples" }, ...G.SAMPLES.map((s) => h("option", { value: s.id }, s.label))),
    h("optgroup", { label: "Start from a template" }, ...G.TEMPLATES.map((t) => h("option", { value: `template:${t.id}` }, t.label))));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // plan saved in this browser stays as it was until the sample is changed.
  // A template is different: it becomes the user's own plan.
  $("sample").addEventListener("change", (e) => {
    const value = e.target.value;
    e.target.value = "";
    if (value.startsWith("template:")) return loadTemplate(G.TEMPLATES.find((x) => `template:${x.id}` === value));
    const s = G.SAMPLES.find((x) => x.id === value);
    if (!s) return;
    flushSave();
    const had = !G.isBlankWork(plan);
    if (had) pushUndo(`loading the sample “${s.label}”`, sampleShowing);
    showSample(s);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up.${G.savedWork(storage) ? " Your own plan is still saved: Back to my work brings it back." : had ? " Undo brings back what you had." : ""}`);
    syncBar();
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToMyWork);

  // Back to one empty task, saved at once, so a reload shows the empty plan
  // and not the example. Undo brings the old plan back while the tab is open.
  function startOver() {
    const had = !G.isBlankWork(plan);
    if (had) record("starting over");
    load(G.blankPlan());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over with one empty task.${had ? " Undo brings back the old plan." : ""}`);
    const first = document.querySelector(".task-name");
    if (first) first.focus();
  }

  // A template replaces what's on screen as the user's own plan, starting
  // next Monday, saved at once. Undo brings back what was there.
  function loadTemplate(t) {
    if (!t) return;
    const next = G.templatePlan(t, G.todayDay());
    const had = sampleShowing || !G.isBlankWork(plan);
    bringIn(next, `loading the template “${t.label}”`, true);
    say(`Loaded the template “${t.label}” as your own plan, starting ${G.niceDate(G.nextMonday(G.todayDay()))}. Change the lengths and dates to fit.${had ? " Undo brings back what you had." : ""}`, "ok");
    $("tasks-title").focus();
  }

  // Puts a new plan in place as the user's own work, saved at once, with an
  // Undo step back to what the user had. When an example is showing, that's
  // the saved plan (kept as a backup when it's replaced); with nothing saved,
  // Undo brings the example back.
  function bringIn(next, label, replacing) {
    flushSave();
    if (sampleShowing) {
      const saved = G.savedWork(storage);
      if (saved && replacing) G.backupWork(storage);
      pushUndo(label, !saved, saved ? JSON.stringify(saved) : undefined);
      if (!saved) undoStack[undoStack.length - 1].clearSaved = true;
      sampleShowing = false;
      sharedCopy = false;
    } else pushUndo(label, false);
    load(next);
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    saveNow();
  }

  // The plan pasted rows go into: the one on screen, or the saved one when
  // an example is showing (an empty plan when nothing is saved).
  function ownPlan() {
    if (!sampleShowing) return plan;
    return G.savedWork(storage) || G.blankPlan();
  }

  function backToMyWork() {
    const saved = G.savedWork(storage);
    if (!saved) return hideNote();
    sampleShowing = false;
    sharedCopy = false;
    load(saved);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    say("Your own plan is back.", "ok");
    syncBar();
    $("tasks-title").focus();
  }

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    if (last.sample) {
      // The sample that was showing comes back as a sample, unsaved.
      clearTimeout(saveTimer);
      saveTimer = null;
      load(JSON.parse(last.json));
      sampleShowing = true;
      sharedCopy = Boolean(last.shared);
      // Nothing was saved before the import or template: forget its save too.
      if (last.clearSaved) forgetSaved();
      history.replaceState(null, "", location.pathname + location.search);
      showSampleNote();
    } else {
      sampleShowing = false;
      load(JSON.parse(last.json));
      changed();
    }
    say(last.done || `Undid ${last.label}.`);
    syncBar();
  });

  $("paste-toggle").addEventListener("click", () => togglePaste(true));
  $("paste-cancel").addEventListener("click", () => togglePaste(false));

  // Escape closes the paste panel and puts focus back on its button.
  $("paste-panel").addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    togglePaste(false);
    $("paste-toggle").focus();
  });

  function togglePaste(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
    else $("paste-toggle").focus();
  }

  $("paste-import").addEventListener("click", () => importRows(false));
  $("paste-add").addEventListener("click", () => importRows(true));

  // Replace the plan puts the pasted tasks in place of the ones there are
  // (Undo brings them back); Add to the plan puts them after them. While an
  // example is showing, "the plan" is the user's own saved plan, not the
  // example.
  function importRows(add) {
    const out = G.importPlan($("paste").value);
    showNotes(out.notes);
    if (!out.plan) {
      say(out.notes[out.notes.length - 1] || "Nothing to import.", "warn");
      return;
    }
    const mine = ownPlan();
    const used = mine.tasks.some(G.isUsed);
    let message;
    if (add) {
      const res = G.appendPlan(mine, out.plan);
      if (!res.added) return say(`There's no room for more tasks: a plan can have up to ${G.MAX_TASKS}.`, "warn");
      bringIn(res.plan, `adding ${count(res.added, "task")}`, false);
      message = `Added ${count(res.added, "task")} to the plan${res.over ? `, and left out ${res.over} over the limit of ${G.MAX_TASKS}` : ""}. Undo takes them out again.`;
    } else {
      bringIn({ ...out.plan, name: mine.name }, "replacing the plan", true);
      message = `Imported ${count(out.plan.tasks.length, "task")}.${used ? " Undo brings back the plan you had." : ""}`;
    }
    showNotes(out.notes);
    $("paste").value = "";
    togglePaste(false);
    say(message, "ok");
  }

  function showNotes(notes) {
    const list = $("import-notes");
    list.replaceChildren(...notes.slice(0, 20).map((n) => h("li", null, n)));
    if (notes.length > 20) list.append(h("li", null, `And ${notes.length - 20} more.`));
    list.hidden = notes.length === 0;
  }

  // ---------------------------------------------------------------------------
  // Task rows

  $("name").addEventListener("input", (e) => {
    plan.name = e.target.value;
    edited();
  });

  $("add-task").addEventListener("click", () => insertTask());

  // Adds a task at the end, or below row `at - 1`, and puts the cursor in
  // its name. Links by row number are renumbered to match.
  function insertTask(at) {
    if (plan.tasks.length >= G.MAX_TASKS) return say(`A plan can have up to ${G.MAX_TASKS} tasks.`, "warn");
    plan = G.addTask(plan, at);
    renderRows();
    edited();
    const i = at === undefined ? plan.tasks.length - 1 : at;
    const input = $(`t${i}-name`);
    if (input) input.focus();
  }

  const FIELDS = [
    { key: "group", head: "Group", type: "text", cls: "group-input", hint: "Group or phase" },
    { key: "name", head: "Task", type: "text", cls: "task-name", hint: "Task name" },
    { key: "start", head: "Start", type: "date", cls: "date-input", hint: "Start date" },
    { key: "days", head: "Working days", type: "number", cls: "days-input", hint: "Working days" },
    { key: "end", head: "Or end date", type: "date", cls: "date-input", hint: "End date" },
    { key: "after", head: "Depends on", type: "text", cls: "after-input", hint: "Depends on" },
    { key: "milestone", head: "Milestone", type: "checkbox", cls: "", hint: "Milestone" },
    { key: "done", head: "% done", type: "number", cls: "done-input", hint: "Percent done" },
  ];

  function renderRows() {
    const table = $("tasks");
    const caption = table.querySelector("caption");
    const head = h("thead", null, h("tr", null,
      h("th", { scope: "col", class: "num" }, "#"),
      ...FIELDS.map((f) => h("th", { scope: "col", class: f.type === "checkbox" ? "center" : null }, f.head)),
      h("th", { scope: "col" }, "Ends"),
      h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Row actions"))));
    const body = h("tbody", null);
    plan.tasks.forEach((task, ti) => {
      const row = h("tr", { "data-task": ti }, h("th", { scope: "row", class: "num" }, String(ti + 1), h("div", { class: "flags", id: `flags-${ti}` })));
      for (const f of FIELDS) {
        const attrs = { type: f.type, id: `t${ti}-${f.key}`, class: f.cls || null, "data-key": f.key, "data-i": ti, "aria-label": `${f.hint}, row ${ti + 1}`, autocomplete: "off" };
        if (f.key === "days") Object.assign(attrs, { min: "1", max: "2000", step: "1", inputmode: "numeric" });
        if (f.key === "done") Object.assign(attrs, { min: "0", max: "100", step: "5", inputmode: "numeric" });
        if (f.key === "name") attrs.placeholder = "Name this task";
        if (f.key === "after") attrs.placeholder = "Task name or #row";
        const input = h("input", attrs);
        if (f.type === "checkbox") input.checked = task.milestone;
        else input.value = task[f.key] === null || task[f.key] === undefined ? "" : String(task[f.key]);
        if (f.key === "days" || f.key === "end") input.disabled = task.milestone;
        row.append(h("td", { class: f.type === "checkbox" ? "center" : null }, input));
      }
      row.append(h("td", { class: "ends", id: `ends-${ti}` }));
      const label = task.name || `Task ${ti + 1}`;
      row.append(h("td", null, h("div", { class: "row-actions" },
        button("+", { "aria-label": `+ Insert a task below ${label}`, title: "Insert a task below", "data-act": "insert", "data-i": ti }, plan.tasks.length >= G.MAX_TASKS),
        button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "up", "data-i": ti }, ti === 0),
        button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "down", "data-i": ti }, ti === plan.tasks.length - 1),
        button("×", { "aria-label": `× Remove ${label}`, title: "Remove this task", class: "delete", "data-act": "del", "data-i": ti }))));
      body.append(row);
    });
    table.replaceChildren(caption, head, body);
    refresh();
  }

  $("tasks").addEventListener("input", (e) => {
    const input = e.target.closest("input[data-key]");
    if (!input) return;
    const t = plan.tasks[Number(input.dataset.i)];
    const key = input.dataset.key;
    if (key === "milestone") {
      t.milestone = input.checked;
      input.closest("tr").querySelectorAll('input[data-key="days"], input[data-key="end"]').forEach((x) => (x.disabled = t.milestone));
    } else if (key === "days") {
      // A task has working days or an end date: typing one clears the other.
      t.days = G.readDays(input.value);
      if (input.value !== "" && t.end) clearField(input, "end", "");
    } else if (key === "end") {
      t.end = input.value;
      if (input.value && t.days !== null) clearField(input, "days", null);
    } else if (key === "done") t.done = G.readDone(input.value);
    else t[key] = input.value;
    edited();
  });

  function clearField(input, key, empty) {
    const i = Number(input.dataset.i);
    plan.tasks[i][key] = empty;
    const other = $(`t${i}-${key}`);
    if (other) other.value = "";
  }

  // Enter in the last task's name adds a task below it.
  $("tasks").addEventListener("keydown", (e) => {
    const input = e.target.closest('input[data-key="name"]');
    if (!input || e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    const i = Number(input.dataset.i);
    if (i === plan.tasks.length - 1) insertTask();
    else {
      const next = $(`t${i + 1}-name`);
      if (next) next.focus();
    }
  });

  $("tasks").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const name = plan.tasks[i].name || `Task ${i + 1}`;
    const kind = act.dataset.act;
    if (kind === "insert") return insertTask(i + 1);
    if (kind === "del") {
      record(`removing ${name}`);
      const res = G.removeTaskReport(plan, i);
      plan = res.plan;
      renderRows();
      edited();
      const lost = res.dropped.map((d) => `${G.taskLabel(plan, d.task)} no longer waits for it (${d.token} was taken out)`);
      say(`Removed ${name}. ${lost.length ? `${lost.join("; ")}. ` : ""}Undo brings it back.`);
      const next = $(`t${Math.min(i, plan.tasks.length - 1)}-name`);
      if (next) next.focus();
      else $("add-task").focus();
      return;
    }
    record(`moving ${name}`);
    plan = G.moveTask(plan, i, kind === "up" ? -1 : 1);
    renderRows();
    edited();
    const again = document.querySelector(`button[data-act="${kind}"][data-i="${i + (kind === "up" ? -1 : 1)}"]`);
    if (again && !again.disabled) again.focus();
  });

  // ---------------------------------------------------------------------------
  // Schedule, chart, table, checks, export

  function refresh() {
    result = G.schedule(plan);
    result.rows.forEach((r, i) => {
      const cell = $(`ends-${i}`);
      if (cell) cell.textContent = r.end === null ? "" : G.niceDate(r.end);
    });
    renderFlags();
    renderChart();
    renderSchedule();
    renderChecks();
    renderExport();
    const status = $("check-status");
    status.textContent = G.summaryLine(result);
    const bad = result.issues.some((x) => x.level !== "info");
    status.className = `check-status${result.counted ? (bad ? " check-status--warn" : " check-status--ok") : ""}`;
    $("project-dates").textContent = result.counted
      ? `Starts ${G.niceDate(result.projectStart)}, ends ${G.niceDate(result.projectEnd)}: ${count(result.totalDays, "working day")}.`
      : "";
  }

  function renderFlags() {
    result.byTask.forEach((issues, ti) => {
      const box = $(`flags-${ti}`);
      if (!box) return;
      box.replaceChildren(...issues.filter((x) => x.level !== "info").map((x) => h("span", { class: `flag flag--${x.level}` }, shortFlag(x))));
      const row = box.closest("tr");
      row.classList.toggle("has-error", issues.some((x) => x.level === "error"));
      row.classList.toggle("has-warning", !issues.some((x) => x.level === "error") && issues.some((x) => x.level === "warning"));
      row.classList.toggle("is-critical", Boolean(result.rows[ti] && result.rows[ti].critical));
    });
  }

  function shortFlag(x) {
    return { loop: "Loop", self: "Loop", "early-start": "Moved", "unknown-dep": "Unknown link", "no-start": "No start", "no-length": "No length", "end-before-start": "Ends early", "no-name": "No name" }[x.kind] || LEVEL[x.level];
  }

  function renderChart() {
    const lay = G.layout(result, { today: G.todayDay() });
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${lay.width} ${lay.height}`);
    svg.setAttribute("width", String(lay.width));
    svg.setAttribute("height", String(lay.height));
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-labelledby", "svg-title");
    svg.setAttribute("aria-describedby", "schedule-title");
    svg.setAttribute("class", "gantt");
    const title = document.createElementNS(SVG_NS, "title");
    title.id = "svg-title";
    title.textContent = `Gantt chart${plan.name ? ` for ${plan.name}` : ""}. ${G.summaryLine(result)}. The table below has the same plan.`;
    svg.append(title);
    for (const it of lay.items) {
      const el = document.createElementNS(SVG_NS, it.tag);
      for (const [k, v] of Object.entries(it.attrs)) el.setAttribute(k, String(v));
      if (it.title) {
        const t = document.createElementNS(SVG_NS, "title");
        t.textContent = it.title;
        el.append(t);
      }
      if (it.text !== undefined) el.append(document.createTextNode(it.text));
      svg.append(el);
    }
    $("chart-wrap").replaceChildren(svg);
  }

  function renderSchedule() {
    const rows = result.rows.filter((r) => r.used);
    if (!rows.length) return $("schedule").replaceChildren(h("p", { class: "empty" }, "Add a task to see the plan."));
    const table = h("table", { class: "schedule-table" },
      h("caption", { class: "visually-hidden" }, "The plan: one task per row, with its dates"),
      h("thead", null, h("tr", null, ...["Group", "Task", "Starts", "Ends", "Working days", "Waits for", "% done", "Critical"].map((x, i) => h("th", { scope: "col", class: [4, 6].includes(i) ? "num" : null }, x)))),
      h("tbody", null, ...rows.map((r) => h("tr", { class: r.critical ? "is-critical" : null },
        h("td", null, r.group),
        h("th", { scope: "row" }, r.label, r.milestone ? h("span", { class: "tag" }, "Milestone") : null),
        h("td", null, r.start === null ? "No dates yet" : G.niceDate(r.start)),
        h("td", null, r.end === null ? "" : G.niceDate(r.end)),
        h("td", { class: "num" }, r.milestone ? "0" : r.days === null ? "" : String(r.days)),
        h("td", null, r.deps.map((j) => result.rows[j].label).join(", ")),
        h("td", { class: "num" }, `${r.done}%`),
        h("td", null, r.critical ? "Yes" : "")))));
    const path = result.criticalPath.length
      ? h("p", { class: "summary-line" }, h("strong", null, "Critical path: "), result.criticalPath.map((i) => result.rows[i].label).join(" → "))
      : null;
    $("schedule").replaceChildren(table);
    if (path) $("schedule").append(path);
  }

  function renderChecks() {
    const box = $("checks");
    if (!result.counted && !result.issues.length) return box.replaceChildren(h("p", { class: "empty" }, "Add a task with a start date to check the plan."));
    const items = [];
    if (result.counted) items.push(h("li", { class: "issue issue--info" },
      h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, "Project end: "), G.niceDate(result.projectEnd)),
      h("p", { class: "issue__text" }, `The plan starts on ${G.niceDate(result.projectStart)} and takes ${count(result.totalDays, "working day")}.`)));
    for (const x of result.issues) items.push(h("li", { class: `issue issue--${x.level}` },
      h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
      h("p", { class: "issue__text" }, x.text),
      h("p", { class: "issue__actions" }, goButton(x))));
    const nodes = [h("ul", { class: "issues" }, ...items)];
    if (!result.issues.some((x) => x.level !== "info")) nodes.unshift(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every task has dates, no task starts before the task it waits for, and there are no loops."));
    box.replaceChildren(...nodes);
  }

  // "Go to the task": the field that fixes the check, such as Depends on
  // for a loop or Start for a task with no start.
  function goButton(x) {
    const field = G.fixField(x);
    const label = G.taskLabel(plan, x.task);
    return h("button", { type: "button", class: "link", "data-go": x.task, "data-field": field, "aria-label": `Go to the task: ${G.FIELD_NAME[field]} of ${label}, row ${x.task + 1}` }, "Go to the task");
  }

  $("checks").addEventListener("click", (e) => {
    const go = e.target.closest("button[data-go]");
    if (!go) return;
    const i = Number(go.dataset.go);
    let target = $(`t${i}-${go.dataset.field}`);
    if (!target || target.disabled) target = $(`t${i}-name`);
    if (target) {
      target.scrollIntoView({ block: "center" });
      target.focus();
    }
  });

  function renderExport() {
    $("export").value = $("format").value === "md" ? G.toMarkdown(result) : G.toCSV(result);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flash(btn);
      say("Copied.", "ok");
    });
  });

  // A table with borders and a header row for Word, Outlook, Confluence,
  // Jira and Teams, and tab-separated rows for Excel.
  $("copy-formatted").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const html = G.toHTMLTable(result);
    const text = G.toTSV(result);
    const plain = () => copyText(text, () => {
      flash(btn);
      say("Copied as plain text; your browser can't copy formatting.", "ok");
    });
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return plain();
    const item = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) });
    navigator.clipboard.write([item]).then(() => {
      flash(btn);
      say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira, Teams or Excel.", "ok");
    }, plain);
  });

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden", "aria-hidden": "true" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  // The button says "Copied" for two seconds.
  function flash(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(btn.flashTimer);
    btn.flashTimer = setTimeout(() => (btn.textContent = btn.dataset.label), 2000);
  }

  // The CSV download starts with a byte order mark, so Excel reads it as UTF-8.
  $("download").addEventListener("click", () => {
    const f = G.exportFile(result, $("format").value);
    download(f.text, f.type, f.name);
  });

  $("download-svg").addEventListener("click", () => {
    download(G.toSVG(result, { today: G.todayDay() }), "image/svg+xml", `${slug(plan.name) || "gantt-chart"}.svg`);
  });

  function download(text, type, name) {
    const blob = new Blob([text], { type });
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(`Downloaded ${name}.`, "ok");
  }

  // Download PNG: the chart as it's drawn on the page. A very long plan is
  // drawn smaller so the picture stays within what browsers can make.
  $("download-png").addEventListener("click", async () => {
    const chart = $("chart-wrap").querySelector("svg");
    const IMG = window.AvinashImage;
    if (!chart || !IMG) return say("Couldn't make a picture in this browser. Use the SVG download instead.", "warn");
    const button = $("download-png");
    button.disabled = true;
    try {
      const blob = await IMG.toPng(chart, { scale: 2 });
      const name = IMG.fileName(plan.name.trim() || "gantt-chart");
      IMG.download(blob, name);
      say(`Downloaded ${name}, a picture of the chart.`, "ok");
    } catch (e) {
      say("Couldn't make the picture in this browser. Use the SVG download instead.", "warn");
    } finally {
      button.disabled = false;
    }
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // State

  function load(next) {
    plan = G.normalize(next);
    $("name").value = plan.name;
    showNotes([]);
    renderRows();
  }

  // Shows a sample, with dates around today, without saving it.
  function showSample(s) {
    load(G.samplePlan(s, G.todayDay()));
    sampleShowing = true;
    sharedCopy = false;
    showSampleNote();
  }

  // Shows a plan from a share link the way a sample is shown: not saved
  // until it's changed. The project bar offers to save it.
  function showShared(next) {
    load(next);
    sampleShowing = true;
    sharedCopy = true;
    showSampleNote();
  }

  function showSampleNote() {
    const mine = Boolean(G.savedWork(storage));
    showNote(sharedCopy ? NOTE.shared : mine ? NOTE.exampleSaved : NOTE.example);
    $("state-note-back").hidden = !mine;
  }

  function edited() {
    refresh();
    changed();
  }

  // The plan has been changed by the user: hide the note, drop a sample
  // link from the address (so a reload shows this plan, not the sample)
  // and save shortly. A changed sample becomes the user's plan; the one
  // saved before is kept as a backup and on the Undo list.
  function changed() {
    const wasShared = sampleShowing && sharedCopy;
    const kept = adopt();
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
    if (kept) {
      keptNote = false;
      say(`${wasShared ? "This shared copy" : "This example"} is now your work. Your earlier work is kept: Undo brings it back.`);
    }
  }

  function adopt() {
    if (!sampleShowing) return false;
    sampleShowing = false;
    sharedCopy = false;
    syncBar();
    const earlier = G.backupWork(storage);
    if (!earlier) return false;
    pushUndo("turning the example into your work", false, JSON.stringify(earlier), "Your earlier plan is back.");
    keptNote = true;
    return true;
  }

  // Called just before a change made with a button, so Undo can go back to
  // the plan as it is now.
  function record(label) {
    adopt();
    pushUndo(label, false);
  }

  function pushUndo(label, sample, json, done) {
    const snap = json || JSON.stringify(plan);
    const top = undoStack[undoStack.length - 1];
    // A sample step remembers whether it was a shared copy, so Undo says so.
    const shared = Boolean(sample) && sharedCopy;
    // The same plan twice in a row is one step, with the newer wording.
    if (top && top.json === snap) return Object.assign(top, { label, sample: Boolean(sample), shared, done });
    undoStack.push({ label, json: snap, sample: Boolean(sample), shared, done });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // Saves, and tells My workspace the plan's name and a short count.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (G.saveWork(storage, plan) && W) W.saved(G.TOOL_ID, G.workInfo(plan));
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  function forgetSaved() {
    try {
      if (storage) storage.removeItem(G.STORAGE_KEY);
    } catch (e) {
      // Blocked storage has nothing saved to forget.
    }
  }

  window.addEventListener("pagehide", flushSave);

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function say(message, tone) {
    const status = $("status");
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" ? " status--ok" : ""}`;
    status.textContent = keptNote ? `${message} Your earlier work is kept as well.` : message;
    keptNote = false;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), tone === "warn" ? 15000 : 8000);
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
  // Project bar (../shared/workspace.js): the project, Share and Comments.
  // A comment can be about a task or a milestone; Go to puts the cursor in
  // its name.

  function focusItem(id) {
    const it = G.commentItems(plan).find((x) => x.id === id);
    const el = it && $(`t${it.index}-name`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
  }

  // The bar looks again after clicks and edits; this is for changes made in code.
  function syncBar() {
    if (bar) bar.refresh();
  }

  if (W) {
    bar = W.register(G.TOOL_ID, {
      items: () => G.commentItems(plan),
      focusItem,
      isSample: () => sampleShowing,
      flush: flushSave,
    });
  }

  // ---------------------------------------------------------------------------
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  // A share link (#share=) comes first, then a sample link, saved work and
  // the example.
  function begin(link) {
    const start = G.startingPoint(location.hash, storage, G.SAMPLES, DEFAULT_SAMPLE, G.todayDay(), link ? link.data : null);
    const sample = start.sampleId && G.SAMPLES.find((x) => x.id === start.sampleId);
    if (start.from === "shared") showShared(start.plan);
    else if (sample) showSample(sample);
    else load(start.plan);
    if (start.from === "saved") showNote(NOTE.saved);
    if (start.from === "damaged") showNote(NOTE.damaged);
    if (link && start.from !== "shared") say("That share link doesn't hold a plan this page can read, so it wasn't opened.", "warn");
    syncBar();
  }

  hideNote();
  if (W && W.hasShare()) W.receiveShare(G.TOOL_ID).then(begin, () => begin(null));
  else begin(null);
})();
