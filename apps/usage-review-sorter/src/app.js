/*
 * The page: reads pasted rows, shows the board, the list, the summary, the
 * editable rows and the rules, and handles the exports. All output is built
 * with DOM methods and textContent, never innerHTML, because pasted rows are
 * untrusted text.
 *
 * One list of rows is the source of truth. The input box, the Edit rows
 * table and the group pickers all change that list, and everything else is
 * drawn from it.
 *
 * After any change, the rows (with your edits and group choices) and any
 * rule changes are saved in this browser's own storage. src/store.js does
 * the reading, writing and checking.
 *
 * The project bar (../shared/workspace.js) does the sharing and comments:
 * this page tells it when the work is saved, which items and groups can be
 * commented on, and whether an example or a shared copy is on screen.
 */
(function () {
  "use strict";

  const S = window.UsageReviewSorter;
  const W = window.AvinashWorkspace || null;
  const TOOL = "usage-review-sorter";
  const $ = (id) => document.getElementById(id);
  const input = $("rows");
  const status = $("status");
  const output = $("output");
  const VIEWS = ["board", "list", "summary", "edit", "rules"];
  const GROUP_NAMES = S.GROUPS.map((g) => g.name);
  const MEANING = Object.fromEntries(S.GROUPS.map((g) => [g.name, g.meaning]));
  const GROUP_CLASS = { Migrate: "g-migrate", Redesign: "g-redesign", Automate: "g-automate", Retire: "g-retire", "Not decided": "g-undecided" };
  const LIST_OF = { type: "type", often: "often", evidence: "evidence", group: "group" };

  let rows = [];
  let format = { delimiter: "\t", hasHeader: true, optional: { uses90: false, users: false }, extraHeaders: [] };
  let issues = [];
  let rules = S.cloneRules(S.DEFAULT_RULES);
  let analyses = [];
  let summary = S.summarize([]);
  let inputTimer = null;
  let editTimer = null;
  let rulesTimer = null;
  let saveTimer = null;
  // "example" while a sample or the first-visit example shows, "shared"
  // while a shared copy from the project bar's Share shows. It isn't saved
  // until it's changed, and then it becomes your work.
  let showing = null;
  // The project bar, or null when storage is blocked or the shared script
  // isn't there. The tool works the same either way.
  let wsBar = null;
  // Undo steps for changes made with buttons and for each field edited in
  // the tables: { label, json, showing, done }, json as saved by store.js.
  // Typing in the box above has the browser's own undo (Ctrl+Z).
  const undoStack = [];
  let editStart = null; // the work as it was when a table field got focus
  let messageUntil = 0;
  let listSort = { key: "index", dir: "asc" };
  const COPIED_FOR = 2000; // how long a copy button says "Copied"
  const MESSAGE_FOR = 8000; // how long an action's message stays in the status line
  const copiedTimers = new Map();
  const FIELD_LABEL = {
    item: "Item", type: "Type", who: "Who uses it", often: "How often", decision: "Decision or task",
    impact: "What happens if it disappears", evidence: "Evidence", group: "Group", confirmedBy: "Confirmed by",
    notes: "Notes", uses90: "Uses in last 90 days", users: "Users",
  };

  const EXAMPLE = "order-system";
  const NOTES = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    restored: "Your work from last time is back. It's saved only in this browser, on this computer.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    unreadable: "The work saved in this browser couldn't be read, so the tool starts empty. Paste your inventory, or try a sample.",
  };
  const note = $("state-note");
  const storage = browserStorage();

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of S.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  for (const g of GROUP_NAMES) $("filter-group").append(h("option", { value: g }, g));
  for (const t of S.LISTS.type.values) $("filter-type").append(h("option", { value: t }, t));

  input.addEventListener("input", () => {
    changed();
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => {
      inputTimer = null;
      importText(input.value);
    }, 250);
  });

  $("sample").addEventListener("change", (e) => {
    const s = S.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    // A sample is for looking at, so it isn't saved until you change it.
    // Until then, your own work stays saved.
    flushSave();
    const had = record(`loading the sample “${s.label}”`);
    loadSample(s);
    showing = "example";
    showNote("example");
    notice(`Loaded the sample “${s.label}”. It's made up, and it isn't saved until you change something.${had ? " Undo brings back what you had." : ""}`, "ok");
  });

  $("file").addEventListener("change", (e) => {
    if (e.target.files[0]) readFile(e.target.files[0]);
    e.target.value = "";
  });

  input.addEventListener("dragover", (e) => {
    e.preventDefault();
    input.classList.add("dragging");
  });
  input.addEventListener("dragleave", () => input.classList.remove("dragging"));
  input.addEventListener("drop", (e) => {
    e.preventDefault();
    input.classList.remove("dragging");
    if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
  });

  $("add-row").addEventListener("click", addRow);
  $("add-row-2").addEventListener("click", addRow);

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToWork);
  $("undo").addEventListener("click", undo);

  // Closing the tab or reloading straight after a change still keeps it.
  window.addEventListener("pagehide", flushSave);


  VIEWS.forEach((name, i) => {
    const tab = $(`tab-${name}`);
    tab.addEventListener("click", () => selectTab(name));
    tab.addEventListener("keydown", (e) => {
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: VIEWS.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      const target = VIEWS[(next + VIEWS.length) % VIEWS.length];
      selectTab(target);
      $(`tab-${target}`).focus();
    });
  });

  for (const id of ["search", "filter-group", "filter-type", "filter-discuss", "filter-unconfirmed"]) $(id).addEventListener("input", renderList);

  // Sortable list columns: press once for A to Z (or low to high), again to
  // reverse. The # column goes back to the sheet's order.
  for (const button of document.querySelectorAll(".list-table .sort")) {
    button.addEventListener("click", () => {
      const key = button.dataset.sort;
      listSort = { key, dir: listSort.key === key && listSort.dir === "asc" ? "desc" : "asc" };
      renderList();
    });
  }

  $("copy-tsv").addEventListener("click", (e) => {
    const table = S.inventoryTable(analyses, exportOptions());
    copyText(S.toTsv(table), e.currentTarget, "Copied. Paste it into the Inventory sheet, in the cell you copied from.");
  });
  $("download-csv").addEventListener("click", () => {
    // The byte order mark tells Excel the file is UTF-8, so quotes and
    // accented letters survive.
    const bom = String.fromCharCode(0xfeff);
    // The CSV has its own Why column, so Notes stay as they are.
    download("usage-review-sorted.csv", bom + S.csvExport(analyses, format, { reasonsInNotes: false }), "text/csv;charset=utf-8");
    say("Downloaded usage-review-sorted.csv.");
  });
  $("copy-md").addEventListener("click", (e) => {
    copyText(S.markdownSummary(analyses), e.currentTarget, "Copied the meeting summary as Markdown.");
  });
  $("copy-summary-formatted").addEventListener("click", (e) => {
    copyRich(S.summaryHtml(analyses), S.summaryText(analyses), e.currentTarget, "Copied the meeting summary with its tables. Paste it into Word, Outlook, Confluence, Jira or Teams.");
  });
  $("print-board").addEventListener("click", () => window.print());

  // Next step: the items being kept go to Prioritization Calculator to be
  // ranked. The work is saved first, so Back in the browser finds it.
  $("handoff-prioritization").addEventListener("click", () => {
    const next = S.handoff(analyses);
    if (!next.sent) return;
    flushSave();
    const H = window.AvinashHandoff;
    if (!H || !H.send(next.payload)) {
      notice("Prioritization Calculator couldn't be opened from here, because this browser blocks the storage the hand-off uses. Download CSV instead, and paste the Item column into Prioritization Calculator.", "warn");
    }
  });

  // Edits in the table: change the row, then redraw everything except the
  // table itself, so the field being typed in keeps its focus.
  const editTable = document.querySelector(".edit-table");
  editTable.addEventListener("input", onEdit);
  editTable.addEventListener("change", onEdit);
  editTable.addEventListener("click", (e) => {
    const button = e.target.closest("[data-remove]");
    if (button) removeRow(button.dataset.remove);
  });

  // One Undo step per field edited in the Edit rows table and the Rules
  // view, not one per key: the work as it was when the field got focus
  // becomes the step when the change is committed. These run after the
  // fields' own handlers, which sit deeper in the page.
  for (const area of [editTable, $("view-rules")]) {
    // Over an example, the first edit's Undo step is the saved work, kept
    // by adopt(), so the example itself isn't kept as a step as well.
    area.addEventListener("focusin", (e) => {
      if (e.target.matches("input, select, textarea")) editStart = showing ? null : snapshot();
    });
    area.addEventListener("change", (e) => {
      if (!e.target.matches("input, select, textarea")) return;
      const now = snapshot();
      if (editStart !== null && now !== editStart) pushUndo(area === editTable ? "your last edit" : "your last change to the rules", editStart, null);
      editStart = now;
    });
  }

  // ---------------------------------------------------------------------------
  // Reading input

  // The first-visit example stays out of the address, so a reload shows the
  // example again, or your saved work once you've changed something.
  function loadSample(s, asExample) {
    input.value = s.text;
    importText(s.text);
    selectTab("board");
    if (!asExample) history.replaceState(null, "", `#sample=${s.id}`);
  }

  // Once your own rows are in, a reload shouldn't bring the sample back.
  function forgetSample() {
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }

  function readFile(file) {
    hideNote();
    forgetSample();
    if (/\.(xlsx|xlsm|xlsb|xls)$/i.test(file.name)) {
      setStatus("That's an Excel workbook. In Excel, select the rows on the Inventory sheet, copy them and paste them here, or save the sheet as CSV first.", "warn");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      // The file replaces what's on the page. Over an example, the work
      // saved before is what Undo brings back.
      let had = false;
      if (showing) {
        const earlier = S.backupSaved(storage);
        if (earlier) {
          pushUndo(`opening ${file.name}`, S.serializeState(earlier), null, "Your earlier work is back.");
          had = true;
        }
        showing = null;
      } else {
        flushSave();
        had = record(`opening ${file.name}`);
      }
      input.value = String(reader.result);
      importText(input.value);
      scheduleSave();
      if (!had) return;
      // Problems with the file's rows stay in the status line.
      if (issues.some((i) => i.level !== "info")) say(`Opened ${file.name}. Undo brings back what you had.`);
      else notice(`Opened ${file.name}. Undo brings back what you had.`, "ok");
    };
    reader.onerror = () => setStatus("That file couldn't be read.", "warn");
    reader.readAsText(file);
  }

  function importText(text) {
    const parsed = S.parseInventory(text);
    rows = parsed.rows;
    format = parsed.format;
    issues = parsed.issues;
    $("opt-header").checked = format.hasHeader;
    renderEditor();
    refresh();
    showStatus();
  }

  // Keeps the input box in step with the rows, so it always holds everything.
  function syncInput() {
    input.value = rows.length ? S.serializeInventory(rows, format) : "";
  }

  function addRow() {
    const row = S.blankRow(format);
    rows.push(row);
    changed();
    syncInput();
    renderEditor();
    refresh();
    selectTab("edit");
    $(`edit-${row.id}-item`).focus();
    say(`Added item ${rows.length}.`);
  }

  function removeRow(id) {
    const index = rows.findIndex((r) => r.id === id);
    if (index < 0) return;
    const name = rows[index].item || `item ${index + 1}`;
    record(`removing ${name}`);
    rows.splice(index, 1);
    changed();
    syncInput();
    renderEditor();
    refresh();
    notice(`Removed ${name}. Undo brings it back.`, "ok");
    const next = rows[index] || rows[index - 1];
    if (next) $(`remove-${next.id}`).focus();
    else $("add-row-2").focus();
  }

  function onEdit(e) {
    const el = e.target;
    const row = rows.find((r) => r.id === el.dataset.row);
    const key = el.dataset.key;
    if (!row || !key) return;
    if (key.startsWith("extra:")) row.extra[Number(key.slice(6))] = el.value;
    else row[key] = el.value;
    changed();
    clearTimeout(editTimer);
    editTimer = setTimeout(() => {
      syncInput();
      refresh();
    }, 250);
  }

  function setGroup(id, value, focusId) {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    record(`changing the group of ${row.item || "an item"}`);
    row.group = value;
    changed();
    syncInput();
    renderEditor();
    refresh();
    const a = analyses.find((x) => x.row.id === id);
    say(value ? `${a.name} is now in ${a.final.group || "Not decided"}, as your choice.` : `${a.name} is back to the suggestion: ${a.suggestion.group}.`);
    const picker = $(focusId);
    if (picker) {
      picker.focus();
      const card = picker.closest(".card-item");
      if (card) {
        card.classList.add("moved");
        setTimeout(() => card.classList.remove("moved"), 1600);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing

  function refresh() {
    analyses = S.analyze(rows, rules);
    summary = S.summarize(analyses);
    output.hidden = rows.length === 0;
    input.classList.toggle("has-rows", rows.length > 0);
    if (!rows.length) return;
    $("headline").textContent = S.headline(summary);
    $("tab-list").textContent = summary.discuss ? `List (${summary.discuss} to discuss)` : "List";
    renderBoard();
    renderList();
    renderSummary();
    renderHandoff();
    if (!$("view-rules").firstChild) renderRules();
  }

  function showStatus() {
    // A message about a button just pressed stays a while, unless there is a
    // problem with the rows to report.
    if (Date.now() < messageUntil && !issues.some((i) => i.level !== "info")) return;
    messageUntil = 0;
    if (!rows.length) {
      const problem = issues.find((i) => i.level === "error");
      if (problem) setStatus(problem.message, "warn");
      else setStatus(input.value.trim() ? "No rows found. Paste rows from the Inventory sheet, with or without the header row." : "", "");
      return;
    }
    const parts = [`Read ${count(summary.listed, "item")}`];
    if (summary.yours) parts.push(`${summary.yours} with your own group`);
    if (summary.disagreements) parts.push(`${count(summary.disagreements, "disagreement")} with the rules`);
    if (summary.weak) parts.push(`${summary.weak} with weak evidence`);
    const notes = issues.map((i) => i.message);
    if (summary.unnamed) notes.push(`${count(summary.unnamed, "row")} without an Item name ${summary.unnamed === 1 ? "is" : "are"} left out.`);
    const bad = issues.some((i) => i.level !== "info");
    setStatus(`${parts.join(" · ")}.${notes.length ? ` ${notes.join(" ")}` : ""}`, bad ? "warn" : "ok");
  }

  function setStatus(text, kind) {
    status.className = kind ? `status status--${kind}` : "status";
    status.textContent = text;
  }

  function notice(text, kind) {
    messageUntil = Date.now() + MESSAGE_FOR;
    setStatus(text, kind);
  }

  // Next step --------------------------------------------------------------------

  function renderHandoff() {
    const next = S.handoff(analyses);
    const button = $("handoff-prioritization");
    button.disabled = !next.sent;
    const left = [];
    if (next.retire) left.push(`${next.retire} to retire`);
    if (next.undecided) left.push(`${next.undecided} not decided`);
    $("handoff-hint").textContent = next.sent
      ? `Sends ${count(next.sent, "item")}, each with its group and the reason in Notes.${left.length ? ` The ${left.join(" and ")} stay here.` : ""}`
      : "Nothing to send yet: no item is in Migrate, Redesign or Automate.";
  }

  // Board ----------------------------------------------------------------------

  function renderBoard() {
    const view = $("view-board");
    const items = analyses.filter((a) => !a.excluded);
    const board = h("div", { class: "board" });
    for (const g of ["Migrate", "Redesign", "Automate", "Retire"]) board.append(lane(g, items.filter((a) => a.final.group === g)));
    view.replaceChildren(board, lane("Not decided", items.filter((a) => !a.final.group || a.final.group === "Not decided"), true));
  }

  function lane(group, list, wide) {
    const id = `lane-${GROUP_CLASS[group]}`;
    return h("section", { class: `lane ${GROUP_CLASS[group]}${wide ? " lane--wide" : ""}`, "aria-labelledby": id },
      h("h2", { class: "lane__title", id, tabindex: "-1" }, group,
        h("span", { class: "lane__count" }, String(list.length), h("span", { class: "visually-hidden" }, list.length === 1 ? " item" : " items"))),
      h("p", { class: "lane__meaning" }, MEANING[group]),
      list.length ? h("ul", { class: "cards" }, ...list.map(card)) : h("p", { class: "empty" }, "Nothing here yet."));
  }

  function card(a) {
    // The id and tabindex are for a comment's Go to.
    const li = h("li", { class: `card-item ${GROUP_CLASS[a.final.group || "Not decided"]}`, id: `card-${a.row.id}`, tabindex: "-1" },
      h("h3", { class: "card-item__name" }, a.name));
    const meta = metaText(a);
    if (meta) li.append(h("p", { class: "card-item__meta" }, meta));
    li.append(sourceBadge(a));
    const why = whyText(a);
    if (why) li.append(h("p", { class: "card-item__why" }, why));
    if (a.disagreement) li.append(discussNote(a));
    if (a.flags.length) li.append(flagList(a.flags, a.row.id));
    li.append(groupPicker(a, "board"));
    return li;
  }

  function metaText(a, withoutType) {
    const s = a.suggestion;
    const parts = [withoutType ? "" : s.type.value || a.row.type, s.often.value || a.row.often];
    if (Number.isFinite(s.users)) parts.push(count(s.users, "user"));
    return parts.filter(Boolean).join(" · ");
  }

  function sourceBadge(a) {
    const s = a.suggestion;
    if (a.final.source === "yours") {
      const label = `Your choice${a.final.group ? "" : `: “${a.final.label}”`}`;
      return h("p", { class: "source source--yours" }, a.confirmed ? `${label} · confirmed by ${a.confirmed}` : `${label} · not confirmed yet`);
    }
    if (s.group === "Not decided") return h("p", { class: "source" }, "No suggestion yet");
    return h("p", { class: "source" }, `Suggested · ${s.confidence} confidence`);
  }

  function whyText(a) {
    const s = a.suggestion;
    if (a.final.source === "suggested") return s.because;
    if (a.disagreement) return "";
    if (s.group === "Not decided") return `The rules can't suggest a group yet: ${lowerFirst(s.because)}`;
    if (s.group === a.final.group) return `The rules agree: ${lowerFirst(s.because)}`;
    return `The rules suggest ${s.group}: ${lowerFirst(s.because)}`;
  }

  function discussNote(a) {
    return h("p", { class: "discuss" }, h("strong", null, "To discuss: "),
      `the rules suggest ${a.disagreement.group}${a.disagreement.confidence ? ` (${a.disagreement.confidence.toLowerCase()} confidence)` : ""}. ${a.disagreement.because}`);
  }

  // Each check has a button that opens Edit rows at the field to fix.
  function flagList(flags, rowId) {
    return h("ul", { class: "flags" }, ...flags.map((f) => h("li", { class: `flag flag--${f.kind}` },
      h("strong", null, f.kind === "weak" ? "Weak evidence: " : "Check: "), f.text,
      f.field ? [" ", goToField(rowId, f.field)] : "")));
  }

  function goToField(rowId, key) {
    const b = h("button", { type: "button", class: "go-to" }, `Go to ${FIELD_LABEL[key] || key}`);
    b.addEventListener("click", () => {
      selectTab("edit");
      const field = $(`edit-${rowId}-${key}`);
      if (!field) return;
      field.scrollIntoView({ block: "center", inline: "nearest" });
      field.focus();
    });
    return b;
  }

  // The picker shows the row's own Group value. "Suggested: X" means no group
  // of your own, so the suggestion is used.
  function groupPicker(a, where) {
    const id = `${where}-group-${a.row.id}`;
    const s = a.suggestion;
    const select = h("select", { id },
      h("option", { value: "" }, `Suggested: ${s.group}`),
      ...GROUP_NAMES.map((g) => h("option", { value: g }, g)));
    const raw = String(a.row.group || "").trim();
    if (raw && !s.chosen.value) select.append(h("option", { value: raw }, `${raw} (as typed)`));
    select.value = raw ? s.chosen.value || raw : "";
    select.addEventListener("change", () => setGroup(a.row.id, select.value, id));
    return h("div", { class: "group-field" },
      h("label", { for: id }, "Group", h("span", { class: "visually-hidden" }, ` for ${a.name}`)),
      select);
  }

  // List -----------------------------------------------------------------------

  function renderList() {
    const body = $("list-body");
    const q = $("search").value.trim().toLowerCase();
    const group = $("filter-group").value;
    const type = $("filter-type").value;
    const discussOnly = $("filter-discuss").checked;
    const unconfirmedOnly = $("filter-unconfirmed").checked;
    const items = analyses.filter((a) => !a.excluded);
    const shown = S.sortItems(items.filter((a) => {
      if (group && (a.final.group || "Not decided") !== group) return false;
      if (type && a.suggestion.type.value !== type) return false;
      if (discussOnly && !a.discuss) return false;
      if (unconfirmedOnly && a.confirmed) return false;
      if (q) {
        const r = a.row;
        const text = [r.item, r.type, r.who, r.often, r.decision, r.impact, r.evidence, r.group, r.confirmedBy, r.notes].join(" ").toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    }), listSort.key, listSort.dir);
    for (const th of document.querySelectorAll(".list-table thead th")) {
      const button = th.querySelector(".sort");
      if (!button) continue;
      const on = button.dataset.sort === listSort.key;
      if (on) th.setAttribute("aria-sort", listSort.dir === "asc" ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
      button.querySelector(".sort__arrow").textContent = on ? (listSort.dir === "asc" ? " ▲" : " ▼") : "";
    }
    body.replaceChildren(...shown.map((a) => {
      const meta = metaText(a, true);
      const why = a.final.source === "suggested" ? a.suggestion.sentence : whyText(a);
      const uses = String(a.row.uses90 || "").trim();
      return h("tr", null,
        h("td", { class: "num" }, String(a.index)),
        h("td", null, h("strong", null, a.name), meta ? h("div", { class: "small" }, meta) : ""),
        h("td", { class: "narrow" }, a.suggestion.type.value || a.row.type || h("span", { class: "muted" }, "None")),
        h("td", { class: GROUP_CLASS[a.final.group || "Not decided"] }, groupPicker(a, "list"), sourceBadge(a)),
        h("td", { class: "narrow" }, a.suggestion.confidence || h("span", { class: "muted" }, "None")),
        h("td", { class: "num" }, uses || h("span", { class: "muted" }, "None")),
        h("td", { class: "why" }, why || "", a.disagreement ? discussNote(a) : ""),
        h("td", null, a.flags.length ? flagList(a.flags, a.row.id) : h("span", { class: "muted" }, "None")));
    }));
    $("list-count").textContent = shown.length === items.length ? `Showing all ${count(items.length, "item")}.` : `Showing ${shown.length} of ${count(items.length, "item")}.`;
  }

  // Summary --------------------------------------------------------------------

  function renderSummary() {
    const view = $("view-summary");
    const pct = (x) => `${Math.round(x * 100)}%`;
    const bar = (share, cls) => {
      const el = h("div", { class: `bar ${cls}`, "aria-hidden": "true" });
      el.style.width = `${Math.round(share * 100)}%`;
      return el;
    };
    const groupTable = h("table", { class: "summary-table" },
      h("caption", null, "What needs to move"),
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Group"), h("th", { scope: "col", class: "num" }, "Items"), h("th", { scope: "col", class: "num" }, "Share"), h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Bar")))),
      h("tbody", null, ...summary.byGroup.map((g) => h("tr", { class: GROUP_CLASS[g.group] },
        h("td", null, g.group),
        h("td", { class: "num" }, String(g.count)),
        h("td", { class: "num" }, pct(g.share)),
        h("td", { class: "bar-cell" }, bar(g.share, ""))))),
      h("tfoot", null, h("tr", null, h("td", null, "Items listed"), h("td", { class: "num" }, String(summary.listed)), h("td", null, ""), h("td", null, ""))));
    const typeTable = h("table", { class: "summary-table" },
      h("caption", null, "By type"),
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Type"), h("th", { scope: "col", class: "num" }, "Items"), h("th", { scope: "col", class: "num" }, "Share"), h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Bar")))),
      h("tbody", null, ...summary.byType.map((t) => h("tr", null,
        h("td", null, t.type),
        h("td", { class: "num" }, String(t.count)),
        h("td", { class: "num" }, pct(t.share)),
        h("td", { class: "bar-cell" }, bar(t.share, "bar--type"))))),
      h("tfoot", null, h("tr", null, h("td", null, "Items listed"), h("td", { class: "num" }, String(summary.listed)), h("td", null, ""), h("td", null, ""))));

    const facts = [
      ["Items listed", String(summary.listed)],
      ["Your own groups", `${summary.yours}, from your sheet or chosen here`],
      ["Suggested by the rules", String(summary.suggested)],
      ["Confirmed by the business owner", `${summary.confirmed} of ${summary.listed}`],
      ["Your choice and the rules disagree", String(summary.disagreements)],
      ["Weak evidence", count(summary.weak, "item")],
    ];
    const notes = [];
    if (summary.noType) notes.push(`${count(summary.noType, "item")} without a type from the template's list.`);
    if (summary.noGroup) notes.push(`${count(summary.noGroup, "item")} with a group the template doesn't list.`);

    view.replaceChildren(
      h("div", { class: "summary-grid" }, h("div", { class: "table-wrap" }, groupTable), h("div", { class: "table-wrap" }, typeTable)),
      h("p", { class: "small" }, `As on the template's Summary sheet, each share is the count divided by all listed items, so items without a group or a type make the shares add up to less than 100%. ${notes.join(" ")}`),
      h("h3", { class: "section-title" }, "Where the decisions stand"),
      h("dl", { class: "facts" }, ...facts.flatMap(([k, v]) => [h("dt", null, k), h("dd", null, v)])));
  }

  // Edit rows ------------------------------------------------------------------

  function editColumns() {
    const cols = [
      { key: "item", label: "Item", cls: "w-l" },
      { key: "type", label: "Type", cls: "w-list" },
      { key: "who", label: "Who uses it", cls: "w-m" },
      { key: "often", label: "How often", cls: "w-list" },
      { key: "decision", label: "Decision or task it supports", cls: "w-l" },
      { key: "impact", label: "What happens if it disappears", cls: "w-l" },
      { key: "evidence", label: "Evidence", cls: "w-list" },
      { key: "group", label: "Group", cls: "w-list" },
      { key: "confirmedBy", label: "Confirmed by", cls: "w-m" },
      { key: "notes", label: "Notes", cls: "w-l" },
      { key: "uses90", label: "Uses in last 90 days", cls: "w-s" },
      { key: "users", label: "Users", cls: "w-s" },
    ];
    format.extraHeaders.forEach((label, i) => cols.push({ key: `extra:${i}`, label, cls: "w-m" }));
    return cols;
  }

  function renderEditor() {
    const cols = editColumns();
    $("edit-head").replaceChildren(h("tr", null,
      h("th", { scope: "col", class: "num" }, "#"),
      ...cols.map((c) => h("th", { scope: "col" }, c.label)),
      h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Remove"))));
    $("edit-body").replaceChildren(...rows.map((row, i) => h("tr", null,
      h("th", { scope: "row", class: "num" }, String(i + 1)),
      ...cols.map((c) => h("td", { class: c.cls }, editField(row, i, c))),
      h("td", null, h("button", { type: "button", class: "link-button", id: `remove-${row.id}`, "data-remove": row.id }, "Remove",
        h("span", { class: "visually-hidden" }, ` item ${i + 1}${row.item ? `, ${row.item}` : ""}`))))));
  }

  function editField(row, i, c) {
    const id = `edit-${row.id}-${c.key.replace(":", "-")}`;
    const value = c.key.startsWith("extra:") ? row.extra[Number(c.key.slice(6))] || "" : row[c.key] || "";
    const label = h("label", { for: id, class: "visually-hidden" }, `${c.label}, item ${i + 1}`);
    let field;
    if (LIST_OF[c.key]) {
      const list = S.LISTS[LIST_OF[c.key]];
      field = h("select", { id, "data-row": row.id, "data-key": c.key },
        h("option", { value: "" }, "(blank)"),
        ...list.values.map((v) => h("option", { value: v }, v)));
      const known = S.normalize(LIST_OF[c.key], value).value;
      if (value && !known) field.append(h("option", { value }, `${value} (as typed)`));
      field.value = known || value;
    } else {
      field = h("input", { type: "text", id, "data-row": row.id, "data-key": c.key, autocomplete: "off" });
      if (c.key === "uses90" || c.key === "users") field.setAttribute("inputmode", "numeric");
      field.value = value;
    }
    return [label, field];
  }

  // Rules ----------------------------------------------------------------------

  function renderRules() {
    const view = $("view-rules");
    const towardText = { Retire: "Retire", Need: "Need (keeps it)", Automate: "Automate", Redesign: "Redesign" };
    const pointsTable = h("table", { class: "points-table" },
      h("caption", null, "Points"),
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Signal"), h("th", { scope: "col" }, "Counts toward"), h("th", { scope: "col" }, "Points"))),
      h("tbody", null, ...S.SIGNALS.map((sig) => {
        const id = `points-${sig.id}`;
        const field = h("input", { type: "number", id, min: "0", max: "9", step: "1", inputmode: "numeric" });
        field.value = String(rules.points[sig.id]);
        field.addEventListener("input", () => {
          const n = Number(field.value);
          rules.points[sig.id] = Number.isFinite(n) && n >= 0 ? n : 0;
          rulesChanged();
        });
        return h("tr", null, h("td", null, h("label", { for: id }, sig.label)), h("td", null, towardText[sig.toward]), h("td", null, field));
      })));

    const lists = h("div", { class: "phrase-lists" }, ...S.PHRASE_LISTS.map((p) => {
      const id = `phrases-${p.id}`;
      const area = h("textarea", { id, spellcheck: "false", "aria-describedby": `${id}-about` });
      area.value = rules.phrases[p.id].join("\n");
      area.addEventListener("input", () => {
        rules.phrases[p.id] = area.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        rulesChanged();
      });
      const where = p.fields.includes("all") ? "" : ` Searches: ${p.fields.map(fieldName).join(", ")}.`;
      return h("div", { class: "phrase-list" },
        h("label", { for: id }, p.label),
        h("p", { id: `${id}-about` }, `${p.description}${where} One phrase per line.`),
        area);
    }));

    const reset = h("button", { type: "button", class: "rules-reset" }, "Reset the rules to the defaults");
    reset.addEventListener("click", () => {
      const had = Boolean(S.rulesChanges(rules));
      if (had) record("resetting the rules");
      rules = S.cloneRules(S.DEFAULT_RULES);
      changed();
      view.replaceChildren();
      renderRules();
      refresh();
      notice(`The rules are back to the defaults.${had ? " Undo brings back your changes." : ""}`, "ok");
      $("view-rules").querySelector("button").focus();
    });

    view.replaceChildren(
      h("p", { class: "rules-intro" },
        "The suggestions come from these points and phrase lists. Change them to fit the words your team uses, and the suggestions update straight away. Your changes are saved in this browser with your rows; to change the defaults for good, edit src/rules.js. ",
        h("a", { href: "#how-it-works" }, "How the points are added up")),
      h("p", { class: "small" }, "Phrases match whole words, with or without endings such as s, ed, ing or ly, so “re-key” also finds “re-keyed”. A * stands for up to three words, so “copy * into excel” finds “copy the list into Excel”."),
      reset,
      h("div", { class: "table-wrap" }, pointsTable),
      h("h3", { class: "section-title" }, "Phrase lists"),
      lists);
  }

  function fieldName(key) {
    return { who: "Who uses it", decision: "Decision or task", impact: "What happens if it disappears", notes: "Notes" }[key] || key;
  }

  function rulesChanged() {
    changed();
    clearTimeout(rulesTimer);
    rulesTimer = setTimeout(refresh, 300);
  }

  // ---------------------------------------------------------------------------
  // Saving your work, the note and Start over

  // Anything you change: the note goes, a reload keeps your version rather
  // than a sample named in the address, and your work is saved shortly after.
  function changed() {
    if (showing) adopt();
    hideNote();
    forgetSample();
    scheduleSave();
  }

  // The first change to an example makes it your work, saved in place of
  // what was saved before. That earlier work is copied aside first
  // (src/store.js), and Undo brings it back.
  function adopt() {
    const kind = showing;
    showing = null;
    const earlier = S.backupSaved(storage);
    if (!earlier) return;
    pushUndo("your change", S.serializeState(earlier), null, "Your earlier work is back.");
    notice(`${kind === "shared" ? "This shared copy" : "This example"} is now your work. Your earlier work is kept: Undo brings it back.`, "ok");
  }

  // The work as it is now, in the same form it is saved in.
  function snapshot() {
    return S.serializeState({ rows, format, text: input.value, rules });
  }

  // Keeps the work as it is now as an Undo step, unless there is nothing.
  function record(label) {
    if (!rows.length && !input.value.trim() && !S.rulesChanges(rules)) return false;
    pushUndo(label, snapshot(), showing);
    return true;
  }

  function pushUndo(label, json, shown, done) {
    undoStack.push({ label, json, showing: shown || null, done: done || "" });
    if (undoStack.length > 50) undoStack.shift();
    $("undo").disabled = false;
  }

  // An example comes back as it was, shown but not saved; your own work
  // comes back and is saved again.
  function undo() {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    const state = S.parseState(last.json);
    if (!state) return;
    for (const t of [inputTimer, editTimer, rulesTimer, saveTimer]) clearTimeout(t);
    inputTimer = editTimer = rulesTimer = saveTimer = null;
    editStart = null;
    $("view-rules").replaceChildren(); // drawn again with the rules that come back
    restore(state);
    forgetSample();
    showing = last.showing;
    if (showing) showNote(showing);
    else {
      hideNote();
      saveNow();
    }
    notice(last.done || `Undid ${last.label}.`, "ok");
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }

  // Saves a change that is still waiting, including text typed in the last
  // moment before the box was read.
  function flushSave() {
    if (!saveTimer) return;
    if (inputTimer) {
      clearTimeout(inputTimer);
      inputTimer = null;
      importText(input.value);
    }
    saveNow();
  }

  // Every save also updates the project's note on this tool: how many
  // items and where they went, shown on My workspace. The summary is the one
  // the page already worked out, so nothing is sorted twice.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (S.saveState(storage, { rows, format, text: input.value, rules }) && W) W.saved(TOOL, S.describeWork(summary));
  }

  function restore(state) {
    rules = state.rules;
    if (!state.rows.length) {
      input.value = state.text;
      importText(state.text);
      return;
    }
    rows = state.rows;
    format = state.format;
    issues = [];
    $("opt-header").checked = format.hasHeader;
    syncInput();
    renderEditor();
    refresh();
    showStatus();
  }

  // Back to the empty page, saved that way so a reload doesn't bring the
  // example back. Your rules stay: they are your tuning, and "Reset the
  // rules" in the Rules view is there for them. Undo brings back what was
  // there: your saved work, when an example was showing over it.
  function startOver() {
    let had = false;
    if (showing) {
      const earlier = S.backupSaved(storage);
      if (earlier) {
        pushUndo("starting over", S.serializeState(earlier), null, "Your earlier work is back.");
        had = true;
      } else {
        had = record("starting over");
      }
    } else {
      flushSave();
      had = record("starting over");
    }
    for (const t of [inputTimer, editTimer, rulesTimer, saveTimer]) clearTimeout(t);
    inputTimer = editTimer = rulesTimer = saveTimer = null;
    const empty = S.startOverState(rules);
    showing = null;
    input.value = empty.text;
    forgetSample();
    rules = empty.rules;
    $("view-rules").replaceChildren(); // drawn again when rows come back
    $("search").value = "";
    $("filter-group").value = "";
    $("filter-type").value = "";
    $("filter-discuss").checked = false;
    $("filter-unconfirmed").checked = false;
    listSort = { key: "index", dir: "asc" };
    $("opt-notes").checked = true;
    selectTab("board");
    importText("");
    saveNow();
    hideNote();
    input.focus();
    if (had) notice(`Started over.${S.rulesChanges(rules) ? " Your rules are kept." : ""} Undo brings back what you had.`, "ok");
  }

  // Shown on an example when work is saved in this browser.
  function backToWork() {
    const saved = S.loadState(storage);
    if (!saved) return hideNote();
    const kind = showing;
    const had = record("going back to your work");
    for (const t of [inputTimer, editTimer, rulesTimer, saveTimer]) clearTimeout(t);
    inputTimer = editTimer = rulesTimer = saveTimer = null;
    $("view-rules").replaceChildren();
    restore(saved);
    forgetSample();
    showing = null;
    hideNote();
    selectTab("board");
    input.focus();
    notice(`Your work is back.${had ? ` Undo shows the ${kind === "shared" ? "shared copy" : "example"} again.` : ""}`, "ok");
  }

  function showNote(kind) {
    $("state-note-text").textContent = NOTES[kind];
    // "Back to my work" only when there is saved work to go back to.
    const saved = kind === "example" || kind === "shared" ? S.loadState(storage) : null;
    $("state-note-back").hidden = !(saved && saved.hasWork);
    note.hidden = false;
  }

  function hideNote() {
    note.hidden = true;
  }

  // Even reading localStorage throws in some blocked or file:// pages.
  function browserStorage() {
    try {
      return window.localStorage || null;
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Exports and small helpers

  function exportOptions() {
    return { header: $("opt-header").checked, reasonsInNotes: $("opt-notes").checked };
  }

  function copyText(text, button, message) {
    const done = () => {
      copied(button);
      say(message);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  // HTML and plain text together, so Word, Outlook, Confluence, Jira and
  // Teams paste real tables, and Excel pastes the tab-separated rows.
  function copyRich(html, text, button, message) {
    const plain = () => copyText(text, button, "Copied as plain text; your browser can't copy formatting.");
    if (typeof ClipboardItem !== "function" || !navigator.clipboard || !navigator.clipboard.write) return plain();
    let item;
    try {
      item = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) });
    } catch (e) {
      return plain();
    }
    navigator.clipboard.write([item]).then(() => {
      copied(button);
      say(message);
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

  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function selectTab(name) {
    for (const t of VIEWS) {
      const on = t === name;
      $(`tab-${t}`).setAttribute("aria-selected", String(on));
      $(`tab-${t}`).tabIndex = on ? 0 : -1;
      $(`view-${t}`).hidden = !on;
    }
  }

  // Announces a change to screen readers without moving focus.
  function say(text) {
    $("live").textContent = "";
    setTimeout(() => ($("live").textContent = text), 50);
  }

  function count(n, word) {
    return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
  }

  function lowerFirst(s) {
    return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
  }

  // Builds an element. Children may be strings (added as text), nodes or
  // arrays of either.
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, val);
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === "") continue;
      el.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // ---------------------------------------------------------------------------
  // The project bar

  // The groups and the items on the board now.
  function items() {
    return rows.length ? S.reviewItems(analyses) : [];
  }

  // "Go to" in a comment: the item's card, or the group's column, on the Board.
  function focusItem(id) {
    const it = items().find((x) => x.id === id);
    if (!it) return;
    selectTab("board");
    const el = it.group ? $(`lane-${GROUP_CLASS[it.group]}`) : $(`card-${it.rowId}`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
  }

  function refreshBar() {
    if (wsBar) wsBar.refresh();
  }

  // A #share= link: the project bar reads it and takes it out of the
  // address. Its rows show like an example, unsaved, with the note; the bar
  // offers to save them as a new project. Resolves true when they showed.
  // A link pasted into this tab later only changes the #: the project bar
  // reloads the page for it, so this runs only when the page opens.
  async function openShareLink() {
    if (!W) {
      forgetSample();
      notice("This link can't be opened here. Open it on avinashba.com, or ask for the CSV.", "warn");
      return false;
    }
    const shared = await W.receiveShare(TOOL);
    const state = shared ? S.readShared(shared.data) : null;
    if (!state) {
      if (shared) notice("This link doesn't hold an inventory this tool can read. Ask for the link again.", "warn");
      refreshBar();
      return false;
    }
    // The saved work stays saved: Back to my work, or Undo, brings it back.
    const saved = S.loadState(storage);
    if (saved && saved.hasWork) pushUndo("opening the link", S.serializeState(saved), null, "Your work is back.");
    $("view-rules").replaceChildren(); // drawn with the shared copy's rules
    restore(state);
    selectTab("board");
    showing = "shared";
    showNote("shared");
    refreshBar();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Start. This runs last, so everything above is defined first.
  // A shared copy from the project bar's Share (#share=...) wins, then a
  // sample link, for example from a guide: #sample=order-system. Without
  // either, your saved work comes back; on a first visit, the example.
  // The note and the results start visible in the page, so filling them in
  // doesn't push the rest of the page down after the first paint. Hide them
  // first; the lines below show them again when there is something to show.
  // Nothing is painted in between.
  hideNote();
  output.hidden = true;
  wsBar = W ? W.register(TOOL, { items, focusItem, isSample: () => showing !== null, flush: flushSave }) : null;
  (async function begin() {
    const planFor = (hash) => S.startPlan({ hash, storage, keptText: input.value, samples: S.SAMPLES, example: EXAMPLE });
    let plan = planFor(location.hash);
    if (plan.kind === "share") {
      if (await openShareLink()) return;
      // The link couldn't be opened (the bar says why) and is out of the
      // address now: carry on as if there had been none.
      plan = planFor("");
    }
    if (plan.kind === "sample") {
      // The link wins, and your saved work stays saved: Back to my work, or
      // Undo, brings it back.
      const saved = S.loadState(storage);
      if (saved && saved.hasWork) pushUndo("opening the sample link", S.serializeState(saved), null, "Your work is back.");
      loadSample(plan.sample);
      showing = "example";
      showNote("example");
    } else if (plan.kind === "saved") {
      restore(plan.state);
      if (plan.state.hasWork) showNote("restored");
    } else if (plan.kind === "kept") {
      importText(input.value); // text kept by the browser after a reload
    } else if (plan.kind === "unreadable") {
      // What was saved couldn't be read: the empty page, and a note saying so.
      importText("");
      showNote("unreadable");
    } else if (plan.kind === "example") {
      loadSample(plan.sample, true);
      showing = "example";
      showNote("example");
    }
    refreshBar();
  })();
})();
