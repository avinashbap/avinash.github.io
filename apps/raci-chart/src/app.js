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
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const R = window.Raci;
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "feature-release";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const WORD = { R: "Responsible", A: "Accountable", C: "Consulted", I: "Informed" };

  let chart = R.blankChart();
  let result = R.check(chart);
  let saveTimer = null;
  let statusTimer = null;
  const storage = R.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of R.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = R.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.chart);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own chart comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(R.blankChart());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with an empty chart of three roles.");
    const first = document.querySelector(".task-input");
    if (first) first.focus();
  }

  $("paste-toggle").addEventListener("click", () => togglePaste(true));
  $("paste-cancel").addEventListener("click", () => togglePaste(false));

  function togglePaste(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
    else $("paste-toggle").focus();
  }

  $("paste-import").addEventListener("click", () => {
    const out = R.importChart($("paste").value);
    showNotes(out.notes);
    if (!out.chart) {
      say(out.notes[0] || "Nothing to import.", "warn");
      return;
    }
    out.chart.name = chart.name;
    load(out.chart);
    changed();
    $("paste").value = "";
    togglePaste(false);
    say(`Imported ${count(out.chart.tasks.length, "task")} and ${count(out.chart.roles.length, "role")}.`, "ok");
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
    chart = R.addTask(chart);
    renderGrid();
    edited();
    const inputs = document.querySelectorAll(".task-input");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  $("add-role").addEventListener("click", () => {
    if (chart.roles.length >= R.MAX_ROLES) return say(`A chart can have up to ${R.MAX_ROLES} roles.`, "warn");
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
    const name = act.dataset.act.startsWith("role") ? chart.roles[i] || `Role ${i + 1}` : chart.tasks[i].name || `Task ${i + 1}`;
    chart = ops[act.dataset.act]();
    renderGrid();
    edited();
    if (act.dataset.act.endsWith("del")) say(`Removed ${name}.`);
    else {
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

  function setFromCell(cell, value) {
    const t = Number(cell.dataset.t);
    const r = Number(cell.dataset.r);
    chart = R.setCell(chart, t, r, value);
    focusCell(t, r);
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
    box.replaceChildren(h("ul", { class: "issues" }, ...result.issues.map((x) =>
      h("li", { class: `issue issue--${x.level}` },
        h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
        h("p", { class: "issue__text" }, x.text)))));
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

  $("copy").addEventListener("click", () => {
    const text = $("export").value;
    const done = () => say("Copied.", "ok");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  });

  function fallbackCopy(text, done) {
    const area = $("export");
    area.select();
    document.execCommand("copy");
    done();
  }

  $("download").addEventListener("click", () => {
    const md = $("format").value === "md";
    const blob = new Blob([$("export").value], { type: md ? "text/markdown" : "text/csv" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(chart.name) || "raci-chart"}.${md ? "md" : "csv"}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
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

  function changed() {
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    R.saveWork(storage, chart);
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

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
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  hideNote();
  const start = R.startingPoint(location.hash, storage, R.SAMPLES, DEFAULT_SAMPLE);
  load(start.chart);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
