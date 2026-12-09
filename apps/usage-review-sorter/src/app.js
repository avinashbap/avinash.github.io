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
 */
(function () {
  "use strict";

  const S = window.UsageReviewSorter;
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

  const EXAMPLE = "order-system";
  const NOTES = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    restored: "Your work from last time is back. It's saved only in this browser, on this computer.",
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
    if (s) {
      // A sample is for looking at, so it isn't saved until you change it.
      // Until then, your own work stays saved.
      flushSave();
      hideNote();
      loadSample(s);
    }
    e.target.value = "";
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

  for (const id of ["search", "filter-group", "filter-type", "filter-discuss"]) $(id).addEventListener("input", renderList);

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

  // Edits in the table: change the row, then redraw everything except the
  // table itself, so the field being typed in keeps its focus.
  const editTable = document.querySelector(".edit-table");
  editTable.addEventListener("input", onEdit);
  editTable.addEventListener("change", onEdit);
  editTable.addEventListener("click", (e) => {
    const button = e.target.closest("[data-remove]");
    if (button) removeRow(button.dataset.remove);
  });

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
    if (/\.xlsx?$/i.test(file.name)) {
      setStatus("That's an Excel workbook. In Excel, select the rows on the Inventory sheet, copy them and paste them here, or save the sheet as CSV first.", "warn");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      input.value = String(reader.result);
      importText(input.value);
      scheduleSave();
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
    rows.splice(index, 1);
    changed();
    syncInput();
    renderEditor();
    refresh();
    say(`Removed ${name}.`);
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
    if (!$("view-rules").firstChild) renderRules();
  }

  function showStatus() {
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
      h("h2", { class: "lane__title", id }, group,
        h("span", { class: "lane__count" }, String(list.length), h("span", { class: "visually-hidden" }, list.length === 1 ? " item" : " items"))),
      h("p", { class: "lane__meaning" }, MEANING[group]),
      list.length ? h("ul", { class: "cards" }, ...list.map(card)) : h("p", { class: "empty" }, "Nothing here yet."));
  }

  function card(a) {
    const li = h("li", { class: `card-item ${GROUP_CLASS[a.final.group || "Not decided"]}` },
      h("h3", { class: "card-item__name" }, a.name));
    const meta = metaText(a);
    if (meta) li.append(h("p", { class: "card-item__meta" }, meta));
    li.append(sourceBadge(a));
    const why = whyText(a);
    if (why) li.append(h("p", { class: "card-item__why" }, why));
    if (a.disagreement) li.append(discussNote(a));
    if (a.flags.length) li.append(flagList(a.flags));
    li.append(groupPicker(a, "board"));
    return li;
  }

  function metaText(a) {
    const s = a.suggestion;
    const parts = [s.type.value || a.row.type, s.often.value || a.row.often];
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

  function flagList(flags) {
    return h("ul", { class: "flags" }, ...flags.map((f) => h("li", { class: `flag flag--${f.kind}` },
      h("strong", null, f.kind === "weak" ? "Weak evidence: " : "Check: "), f.text)));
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
    const items = analyses.filter((a) => !a.excluded);
    const shown = items.filter((a) => {
      if (group && (a.final.group || "Not decided") !== group) return false;
      if (type && a.suggestion.type.value !== type) return false;
      if (discussOnly && !a.discuss) return false;
      if (q) {
        const r = a.row;
        const text = [r.item, r.type, r.who, r.often, r.decision, r.impact, r.evidence, r.group, r.confirmedBy, r.notes].join(" ").toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
    body.replaceChildren(...shown.map((a) => {
      const meta = metaText(a);
      const why = a.final.source === "suggested" ? a.suggestion.sentence : whyText(a);
      return h("tr", null,
        h("td", { class: "num" }, String(a.index)),
        h("td", null, h("strong", null, a.name), meta ? h("div", { class: "small" }, meta) : ""),
        h("td", { class: GROUP_CLASS[a.final.group || "Not decided"] }, groupPicker(a, "list"), sourceBadge(a)),
        h("td", { class: "why" }, why || "", a.disagreement ? discussNote(a) : ""),
        h("td", null, a.flags.length ? flagList(a.flags) : h("span", { class: "muted" }, "None")));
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
      rules = S.cloneRules(S.DEFAULT_RULES);
      changed();
      view.replaceChildren();
      renderRules();
      refresh();
      say("The rules are back to the defaults.");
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
    hideNote();
    forgetSample();
    scheduleSave();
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

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    S.saveState(storage, { rows, format, text: input.value, rules });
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

  // Back to the empty page, with the default rules, and saved that way so a
  // reload doesn't bring the example back.
  function startOver() {
    for (const t of [inputTimer, editTimer, rulesTimer, saveTimer]) clearTimeout(t);
    inputTimer = editTimer = rulesTimer = saveTimer = null;
    input.value = "";
    forgetSample();
    rules = S.cloneRules(S.DEFAULT_RULES);
    $("view-rules").replaceChildren(); // drawn again when rows come back
    $("search").value = "";
    $("filter-group").value = "";
    $("filter-type").value = "";
    $("filter-discuss").checked = false;
    $("opt-notes").checked = true;
    selectTab("board");
    importText("");
    saveNow();
    hideNote();
    input.focus();
  }

  function showNote(kind) {
    $("state-note-text").textContent = NOTES[kind];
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
    const label = button.textContent;
    const done = () => {
      button.textContent = "Copied";
      say(message);
      setTimeout(() => (button.textContent = label), 1500);
    };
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
  // Start. This runs last, so everything above is defined first.
  // A sample can be linked to, for example from a guide: #sample=order-system.
  // Without one, your saved work comes back; on a first visit, the example.
  // The note and the results start visible in the page, so filling them in
  // doesn't push the rest of the page down after the first paint. Hide them
  // first; the lines below show them again when there is something to show.
  // Nothing is painted in between.
  hideNote();
  output.hidden = true;
  const plan = S.startPlan({ hash: location.hash, storage, keptText: input.value, samples: S.SAMPLES, example: EXAMPLE });
  if (plan.kind === "sample") {
    loadSample(plan.sample);
  } else if (plan.kind === "saved") {
    restore(plan.state);
    if (plan.state.hasWork) showNote("restored");
  } else if (plan.kind === "kept") {
    importText(input.value); // text kept by the browser after a reload
  } else if (plan.kind === "example") {
    loadSample(plan.sample, true);
    showNote("example");
  }
})();
