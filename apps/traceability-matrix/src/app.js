/*
 * The page: holds the matrix being edited, draws the lists, the grid, the
 * coverage report and the export. Everything on screen is built with DOM
 * methods and textContent, never innerHTML, because pasted rows are
 * untrusted text.
 *
 * The lists are rebuilt only after structural changes (an entry added,
 * moved, removed or renamed), so typing never loses focus. refresh() redraws
 * the grid, the report and the export.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made (src/storage.js). A sample, whether picked, linked or opened as the
 * example on a first visit, is never saved by itself. The first change to
 * one makes it the user's work: what was saved before is copied to a backup
 * key and kept on the Undo list. Undo covers every change made with a
 * button, and each field edit as one step.
 *
 * The page belongs to a project (../shared/workspace.js, loaded first): the
 * matrix is saved under that project's key, the project bar sits above the
 * tool, and a share link (#share=…) opens as a shared copy, shown like a
 * sample. Comments can be about each requirement and each item.
 */
(function () {
  "use strict";

  const T = window.Trace;
  const W = window.AvinashWorkspace || null;
  const TOOL_ID = "traceability-matrix";
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "customer-account";
  const SAVE_DELAY = 400;
  const LIST_KINDS = ["requirement", ...T.KINDS];
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved matrix couldn't be read, so the page starts with an empty matrix. Add a requirement, or pick a sample to see how it works.",
  };
  const ADOPTED = {
    example: "This example is now your work. Your earlier work is kept: Undo brings it back.",
    shared: "This shared copy is now your work. Your earlier work is kept: Undo brings it back.",
  };

  let matrix = T.blankMatrix();
  let analysis = T.analyze(matrix);
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;   // a sample is on screen and hasn't been saved
  let sampleKind = "example";  // what that sample is: "example" or "shared" (from a share link)
  let editStart = null;        // { json, sample } when focus entered a field, for undoing typed edits
  let pendingNote = "";        // said after the next message in this same action
  const storage = T.openStorage(window);
  const undoStack = [];

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of T.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = T.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    flushSave();
    if (had) record(`loading the ${s.label.toLowerCase()} sample`);
    load(s.matrix);
    showSample("example");
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the ${s.label.toLowerCase()} sample. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Saved at once, so a reload shows the empty matrix and not the example.
  // Undo brings the old matrix back while the tab is open.
  function startOver() {
    if (hasWork() && !sampleShowing && !window.confirm("Clear the whole matrix and start over?")) return;
    const had = hasWork();
    const wasSample = sampleShowing;
    const what = sampleKind === "shared" ? "shared copy" : "example";
    if (had) record("starting over");
    load(T.blankMatrix());
    changed("Your earlier work is kept: Undo brings it back.");
    saveNow();
    const undoNote = wasSample ? ` Undo brings the ${what} back.` : " Undo brings back the old matrix.";
    say(`Cleared. Add your first requirement.${had && !pendingNote ? undoNote : ""}`);
    $("name").focus();
  }

  // The saved work, back in place of the sample on screen. Nothing is
  // written: it's already saved.
  $("state-note-back").addEventListener("click", () => {
    const saved = savedWork();
    if (!saved) return;
    const kind = sampleKind;
    pushUndo("going back to your work", JSON.stringify(matrix), true);
    load(saved);
    sampleShowing = false;
    hideNote();
    dropSampleLink();
    say(`Back to your work. Undo shows the ${kind === "shared" ? "shared copy" : "example"} again.`, "ok");
    refreshBar();
    $("name").focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    editStart = null;
    load(JSON.parse(last.json));
    if (last.sample) {
      // It was an unsaved sample, so it's shown as one again, and the
      // work saved in this browser stays as it is.
      clearTimeout(saveTimer);
      saveTimer = null;
      showSample(last.kind || "example");
    } else {
      sampleShowing = false;
      hideNote();
      changed();
    }
    updateUndo();
    say(`Undid ${last.label}.`);
    refreshBar();
  });

  // Typing shouldn't add an undo step per key. The matrix as it was when a
  // field got focus becomes one step when the field's change is committed.
  // Field handlers run first, because they sit deeper in the page.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isMatrixField(e.target)) editStart = { json: JSON.stringify(matrix), sample: sampleShowing };
  });
  main.addEventListener("change", (e) => {
    if (!isMatrixField(e.target) || !editStart) return;
    const now = JSON.stringify(matrix);
    if (now !== editStart.json) pushUndo("your last edit", editStart.json, editStart.sample);
    editStart = { json: now, sample: sampleShowing };
  });

  // Fields that edit the matrix. The sample picker, paste, filter and export
  // controls change it in other ways, or not at all.
  function isMatrixField(el) {
    return el.matches("input, select, textarea") && !el.closest(".top-tools, #paste-panel, .grid-tools, .export-tools, #export");
  }

  $("paste-toggle").addEventListener("click", () => setPasteOpen($("paste-panel").hidden));
  $("paste-cancel").addEventListener("click", () => setPasteOpen(false));

  // Escape closes the paste panel and puts focus back on its button.
  $("paste-panel").addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    setPasteOpen(false);
    $("paste-toggle").focus();
  });

  function setPasteOpen(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
    else $("paste-toggle").focus();
  }

  // A CSV file goes into the box, to check before adding. An Excel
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
        say(`Opened ${file.name}. Check the rows, then press Add these rows.`, "ok");
      };
      reader.onerror = () => say(`Couldn't read ${file.name}.`, "warn");
      reader.readAsText(file);
    };
    head.onerror = () => say(`Couldn't read ${file.name}.`, "warn");
    head.readAsArrayBuffer(file.slice(0, 8));
  });

  // A whole matrix, one row per requirement with its stories, tests,
  // designs and releases, such as this tool's own CSV: everything in it is
  // added, links included. Nothing already here is removed.
  function addMatrixTable(text, kind) {
    const r = T.importMatrixTable(matrix, text, kind);
    if (!r) return false;
    record("adding the pasted matrix");
    matrix = r.matrix;
    $("paste").value = "";
    setPasteOpen(false);
    showNotes([]);
    renderAll();
    changed();
    const added = ["requirement", ...T.KINDS].filter((k) => r.added[k]).map((k) => kindCount(k, r.added[k]));
    if (r.links) added.push(count(r.links, "link"));
    const updated = Object.values(r.updated).reduce((a, b) => a + b, 0);
    const what = added.length ? `Added ${joinList(added)}` : "Nothing new to add";
    if (r.full) showNotes([`${r.full} ${r.full === 1 ? "entry" : "entries"} didn't fit: a list holds up to ${T.MAX_ENTRIES.toLocaleString("en-US")} entries.`]);
    say(`${what}${updated ? `, and updated the text of ${updated}` : ""}. Undo puts the matrix back as it was.`, "ok");
    return true;
  }

  function joinList(items) {
    return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  $("paste-import").addEventListener("click", () => {
    const kind = $("paste-kind").value;
    if (addMatrixTable($("paste").value, kind)) return;
    const list = kind === "requirement" ? matrix.requirements : matrix.items[kind];
    const parsed = T.parseEntries($("paste").value, kind, list);
    if (!parsed.rows.length) {
      say("There were no rows to add. Paste some rows first.", "warn");
      return;
    }
    record("adding the pasted rows");
    const result = T.importEntries(matrix, kind, parsed);
    matrix = result.matrix;
    if (T.OPTIONAL_KINDS.includes(kind)) matrix.extras[kind] = true;
    $("paste").value = "";
    setPasteOpen(false);
    showNotes(result.notes);
    renderAll();
    changed();
    say(`Added ${kindCount(kind, result.added)}${result.updated ? `, updated ${result.updated}` : ""}. Undo puts the list back as it was.`, "ok");
  });

  // ---------------------------------------------------------------------------
  // Lists

  $("name").addEventListener("input", (e) => {
    matrix.name = T.cleanText(e.target.value);
    changed();
    refresh();
  });

  for (const kind of LIST_KINDS) {
    $(`add-${kind}`).addEventListener("click", () => {
      const list = kind === "requirement" ? matrix.requirements : matrix.items[kind];
      if (list.length >= T.MAX_ENTRIES) return say(`This list is full: it holds up to ${T.MAX_ENTRIES.toLocaleString("en-US")} entries.`, "warn");
      record(`adding a ${kind === "requirement" ? "requirement" : T.KIND_INFO[kind].one}`);
      matrix = T.addEntry(matrix, kind, "");
      renderList(kind);
      changed();
      refresh();
      const inputs = $(`list-${kind}`).querySelectorAll(".entry-text");
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
  }

  for (const kind of T.OPTIONAL_KINDS) {
    $(`extra-${kind}`).addEventListener("change", (e) => {
      matrix.extras[kind] = e.target.checked;
      showKinds();
      changed();
      refresh();
    });
  }

  function renderList(kind) {
    const box = $(`list-${kind}`);
    box.textContent = "";
    const list = kind === "requirement" ? matrix.requirements : matrix.items[kind];
    const word = kind === "requirement" ? "requirement" : T.KIND_INFO[kind].one;
    list.forEach((entry, i) => {
      const id = h("input", { type: "text", class: "entry-id", "aria-label": `Id of ${word} ${i + 1}`, autocomplete: "off", spellcheck: "false" });
      id.value = entry.id;
      // Its id is where a comment's Go to goes (T.commentItems).
      const text = h("input", { type: "text", id: T.entryFieldId(kind, i), class: "entry-text", "aria-label": `Text of ${word} ${entry.id}`, autocomplete: "off", placeholder: `Describe the ${word}` });
      text.value = entry.text;
      id.addEventListener("change", () => {
        const r = T.renameEntry(matrix, kind, entry.id, id.value);
        if (!r.ok) {
          say(r.reason === "duplicate" ? `${T.cleanId(id.value)} is already in use. Each id must be different.` : "An id can't be empty.", "warn");
          id.value = entry.id;
          return;
        }
        matrix = r.matrix;
        renderList(kind);
        changed();
        refresh();
      });
      text.addEventListener("input", () => {
        matrix = T.setText(matrix, kind, entry.id, text.value);
        changed();
        refresh();
      });
      const actions = h("span", { class: "row-actions" },
        button("Up", { "aria-label": `Up: move ${entry.id} up` }, i === 0, () => move(kind, entry.id, -1)),
        button("Down", { "aria-label": `Down: move ${entry.id} down` }, i === list.length - 1, () => move(kind, entry.id, 1)),
        button("Remove", { class: "delete", "aria-label": `Remove ${entry.id}` }, false, () => remove(kind, entry.id)));
      box.append(h("div", { class: "entry", "data-id": entry.id }, id, text, actions));
    });
    markGaps();
  }

  function move(kind, id, step) {
    record(`moving ${id} ${step < 0 ? "up" : "down"}`);
    matrix = T.moveEntry(matrix, kind, id, step);
    renderList(kind);
    changed();
    refresh();
    const row = [...$(`list-${kind}`).children].find((r) => r.dataset.id === id);
    if (row) row.querySelector(step < 0 ? "button" : "button:nth-child(2)").focus();
  }

  function remove(kind, id) {
    const links = matrix.links.filter((l) => (kind === "requirement" ? T.sameId(l.req, id) : l.kind === kind && T.sameId(l.item, id))).length;
    record(`removing ${id}`);
    matrix = T.removeEntry(matrix, kind, id);
    renderList(kind);
    changed();
    refresh();
    say(`Removed ${id}${links ? ` and its ${count(links, "link")}` : ""}. Undo brings it back.`);
    $(`add-${kind}`).focus();
  }

  function showKinds() {
    for (const k of T.OPTIONAL_KINDS) {
      $(`kind-${k}`).hidden = !matrix.extras[k];
      $(`extra-${k}`).checked = matrix.extras[k];
    }
  }

  // A red edge on requirements that miss a story or a test.
  function markGaps() {
    for (const row of $("list-requirement").children) {
      const r = analysis.rows.find((x) => x.id === row.dataset.id);
      row.classList.toggle("is-gap", Boolean(r && r.status !== "covered"));
    }
  }

  // ---------------------------------------------------------------------------
  // Grid

  $("filter").addEventListener("change", refresh);

  $("grid").addEventListener("click", (e) => {
    const b = e.target.closest(".link-cell");
    if (!b) return;
    const { req, kind, item } = b.dataset;
    if (!T.isLinked(matrix, req, kind, item) && matrix.links.length >= T.MAX_LINKS) {
      return say(`This matrix is full: it holds up to ${T.MAX_LINKS.toLocaleString("en-US")} links.`, "warn");
    }
    record(`${T.isLinked(matrix, req, kind, item) ? "unlinking" : "linking"} ${req} and ${item}`);
    matrix = T.toggleLink(matrix, req, kind, item);
    changed();
    refresh();
    const again = [...$("grid").querySelectorAll(".link-cell")].find((x) => x.dataset.req === req && x.dataset.kind === kind && x.dataset.item === item);
    if (again) again.focus();
  });

  function renderGrid() {
    const grid = $("grid");
    const caption = grid.querySelector("caption");
    grid.textContent = "";
    grid.append(caption);
    const kinds = analysis.kinds.filter((k) => matrix.items[k].length);
    const empty = !matrix.requirements.length || !kinds.length;
    $("grid-empty").hidden = !empty;
    grid.hidden = empty;
    if (empty) return;

    const top = h("tr", null, h("th", { rowspan: "2", scope: "col" }, "Requirement"));
    const sub = h("tr");
    for (const k of kinds) {
      top.append(h("th", { colspan: String(matrix.items[k].length), scope: "colgroup", class: "group-start" }, T.KIND_INFO[k].title));
      matrix.items[k].forEach((it, i) => sub.append(h("th", { scope: "col", title: it.text, class: i === 0 ? "group-start" : null }, it.id)));
    }
    top.append(h("th", { rowspan: "2", scope: "col" }, "Status"));
    grid.append(h("thead", null, top, sub));

    const body = h("tbody");
    const rows = T.filterRows(analysis, $("filter").value);
    for (const r of rows) {
      const tr = h("tr", { class: r.status === "covered" ? null : "is-gap" }, h("th", { scope: "row" }, h("strong", null, r.id), r.text));
      for (const k of kinds) {
        matrix.items[k].forEach((it, i) => {
          const on = T.isLinked(matrix, r.id, k, it.id);
          const b = h("button", {
            type: "button", class: "link-cell", "aria-pressed": String(on),
            "aria-label": `${on ? "Linked" : "Not linked"}: ${r.id} and ${T.KIND_INFO[k].one} ${it.id}`,
            "data-req": r.id, "data-kind": k, "data-item": it.id,
          }, on ? "✓" : "");
          tr.append(h("td", { class: `cell${i === 0 ? " group-start" : ""}` }, b));
        });
      }
      tr.append(h("td", { class: "status-cell" }, h("span", { class: `tag ${r.status === "covered" ? "tag--covered" : "tag--gap"}` }, T.STATUS_LABEL[r.status])));
      body.append(tr);
    }
    if (!rows.length) body.append(h("tr", null, h("td", { colspan: String(2 + kinds.reduce((n, k) => n + matrix.items[k].length, 0)), class: "empty" }, "No requirements match this filter.")));
    grid.append(body);

    // How many requirements each item traces to; zero is an orphan.
    const foot = h("tr", null, h("th", { scope: "row" }, "Requirements traced"));
    for (const k of kinds) {
      matrix.items[k].forEach((it, i) => {
        const n = T.linkedRequirements(matrix, k, it.id).length;
        foot.append(h("td", { class: [i === 0 ? "group-start" : "", n ? "" : "is-orphan"].join(" ").trim() || null }, String(n)));
      });
    }
    foot.append(h("td"));
    grid.append(h("tfoot", null, foot));
  }

  // ---------------------------------------------------------------------------
  // Report

  function renderReport() {
    const box = $("report");
    box.textContent = "";
    const a = analysis;
    const badge = $("coverage-badge");
    badge.textContent = a.total ? `${a.coverage}% covered` : "No requirements yet";
    badge.className = `check-status${a.total && a.coverage === 100 ? " check-status--ok" : a.total ? " check-status--warn" : ""}`;
    if (!a.total) {
      box.append(h("p", { class: "empty" }, "Add a requirement to see coverage."));
      return;
    }
    box.append(h("ul", { class: "stats", "aria-label": "Coverage in numbers" },
      stat(`${a.coverage}%`, "covered (a story and a test)"),
      stat(`${a.storyCoverage}%`, "have a user story"),
      stat(`${a.testCoverage}%`, "have a test"),
      stat(String(a.total), a.total === 1 ? "requirement" : "requirements")));

    const issues = h("ul", { class: "issues" });
    finding(issues, a.noStory, "requirement", "with no user story", "Nothing says how these will be built", "error", { req: "story" });
    finding(issues, a.noTest, "requirement", "with no test", "Nothing checks these work", "error", { req: "test" });
    for (const k of T.OPTIONAL_KINDS) finding(issues, a.missing[k], "requirement", `with no ${T.KIND_INFO[k].one}`, "", "warning", { req: k });
    for (const k of a.kinds) {
      finding(issues, a.orphans[k], T.KIND_INFO[k].one, "that traces to no requirement", "Extra work, or a requirement missing from the list", "warning", { item: k });
    }
    if (!issues.children.length) box.append(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every requirement has a story and a test, and everything traces to a requirement."));
    else box.append(issues);
  }

  function stat(value, label) {
    return h("li", { class: "stat" }, h("span", { class: "stat__value" }, value), h("span", { class: "stat__label" }, label));
  }

  // Each id in a finding is a button that goes to where it's fixed: for a
  // requirement, its row in the grid, on the first cell of the kind it's
  // missing; for an item that traces to nothing, its column in the grid.
  function finding(list, ids, word, what, why, level, target) {
    if (!ids.length) return;
    const noun = ids.length === 1 ? word : word === "user story" ? "user stories" : `${word}s`;
    const verb = what.startsWith("that") && ids.length > 1 ? what.replace("traces", "trace") : what;
    const text = h("p", { class: "issue__text" });
    ids.forEach((id, i) => {
      if (i) text.append(", ");
      const go = h("button", { type: "button", class: "link", "aria-label": `${id}: go to it in the grid` }, id);
      go.addEventListener("click", () => goTo(target, id));
      text.append(go);
    });
    text.append(why ? `. ${why}.` : ".");
    list.append(h("li", { class: `issue issue--${level}` },
      h("p", { class: "issue__title" }, `${ids.length} ${noun} ${verb}`), text));
  }

  // target is { req: kind } for a requirement missing that kind, or
  // { item: kind } for an item that traces to no requirement.
  function goTo(target, id) {
    const cells = () => [...$("grid").querySelectorAll(".link-cell")];
    const match = (b) => (target.req ? b.dataset.kind === target.req && T.sameId(b.dataset.req, id) : b.dataset.kind === target.item && T.sameId(b.dataset.item, id));
    let cell = cells().find(match);
    if (!cell && $("filter").value !== "all") {
      // The filter hides the row, so show every requirement.
      $("filter").value = "all";
      refresh();
      cell = cells().find(match);
    }
    if (cell) return focusFlash(cell, cell.closest("tr"));
    // Not in the grid, for example when there are no tests to link yet:
    // the entry in its list instead.
    const kind = target.req ? "requirement" : target.item;
    const row = [...$(`list-${kind}`).children].find((r) => T.sameId(r.dataset.id, id));
    if (row) focusFlash(row.querySelector(".entry-text") || row.querySelector("input"), row);
  }

  function focusFlash(el, row) {
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
    if (!row) return;
    row.classList.remove("flash");
    void row.offsetWidth;
    row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), 1600);
  }

  // ---------------------------------------------------------------------------
  // Export

  $("format").addEventListener("change", renderExport);
  $("copy").addEventListener("click", () => copyText($("export").value, () => {
    showCopied($("copy"));
    say("Copied.", "ok");
  }));

  // HTML for Word, Outlook, Confluence, Jira and Teams, with tab-separated
  // text alongside, which Excel and plain-text boxes use.
  $("copy-formatted").addEventListener("click", (e) => {
    const b = e.currentTarget;
    const html = T.toHTML(matrix);
    const plain = T.toTSV(matrix);
    const asText = () => copyText(plain, () => {
      showCopied(b);
      say("Copied as plain text; your browser can't copy formatting.", "warn");
    });
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return asText();
    let item;
    try {
      item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      });
    } catch (err) {
      return asText();
    }
    navigator.clipboard.write([item]).then(() => {
      showCopied(b);
      say("Copied the matrix as a table. Paste it into Word, Outlook, Confluence, Jira or Teams, or into Excel to get columns.", "ok");
    }, asText);
  });

  $("download").addEventListener("click", () => {
    const md = $("format").value === "md";
    // A byte order mark tells Excel the CSV is UTF-8, so characters such as
    // "é" or "€" open correctly.
    const body = md ? $("export").value : `\uFEFF${$("export").value}`;
    const blob = new Blob([body], { type: md ? "text/markdown;charset=utf-8" : "text/csv;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(matrix.name) || "traceability-matrix"}.${md ? "md" : "csv"}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
  });
  $("print").addEventListener("click", () => window.print());

  function renderExport() {
    $("export").value = $("format").value === "md" ? T.toMarkdown(matrix) : T.toCSV(matrix);
  }

  // ---------------------------------------------------------------------------
  // State

  function load(m) {
    matrix = T.normalize(m);
    $("name").value = matrix.name;
    $("import-notes").hidden = true;
    renderAll();
  }

  function renderAll() {
    showKinds();
    analysis = T.analyze(matrix);
    for (const k of LIST_KINDS) renderList(k);
    refresh();
  }

  function refresh() {
    analysis = T.analyze(matrix);
    renderGrid();
    renderReport();
    renderExport();
    markGaps();
  }

  // The matrix has been changed by the user: hide the note, drop a sample
  // link from the address (it would win over the saved matrix on reload)
  // and save shortly. The first change to a sample makes it the user's work.
  function changed(adoptNote) {
    adopt(adoptNote);
    hideNote();
    dropSampleLink();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // Before a sample is saved over the user's own work, that work is copied
  // to the backup key and put on the Undo list.
  function adopt(note) {
    if (!sampleShowing) return;
    sampleShowing = false;
    const earlier = T.backupSavedWork(storage);
    if (!earlier) return;
    // The first Undo now brings the earlier work back, so the field being
    // typed in doesn't add a step of its own on top.
    editStart = null;
    const shared = sampleKind === "shared";
    pushUndo(`making the ${shared ? "shared copy" : "example"} your work`, JSON.stringify(earlier), false);
    const said = note || ADOPTED[shared ? "shared" : "example"];
    say(said, "ok");
    pendingNote = said;
    setTimeout(() => (pendingNote = ""), 0);
  }

  // Saves the matrix, then tells the project bar what's in it.
  function saveNow() {
    adopt();
    clearTimeout(saveTimer);
    saveTimer = null;
    if (T.saveWork(storage, matrix) && W && typeof W.saved === "function") {
      W.saved(TOOL_ID, { title: matrix.name, summary: T.summary(matrix) });
    }
  }

  function dropSampleLink() {
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  }

  // Saved work that isn't blank, or null.
  function savedWork() {
    const saved = T.loadWork(storage);
    return saved && !T.isBlankWork(saved) ? saved : null;
  }

  // The matrix on screen is a sample that isn't saved: an example, or a
  // shared copy from a link.
  function showSample(kind) {
    sampleShowing = true;
    sampleKind = kind === "shared" ? "shared" : "example";
    showNote(NOTE[sampleKind]);
    $("state-note-back").hidden = !savedWork();
  }

  // Called just before a change made with a button, so Undo can go back to
  // the matrix as it is now.
  function record(label) {
    pushUndo(label, JSON.stringify(matrix), sampleShowing);
  }

  // A step back to a sample remembers which kind it was, so Undo shows it
  // with the right note.
  function pushUndo(label, json, sample) {
    undoStack.push({ label, json, sample: Boolean(sample), kind: sample ? sampleKind : "" });
    if (undoStack.length > 100) undoStack.shift();
    updateUndo();
  }

  function updateUndo() {
    $("undo").disabled = !undoStack.length;
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  function hasWork() {
    return !T.isBlankWork(matrix);
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function showNotes(notes) {
    const list = $("import-notes");
    list.textContent = "";
    for (const n of notes.slice(0, 20)) list.append(h("li", null, n));
    if (notes.length > 20) list.append(h("li", null, `And ${notes.length - 20} more.`));
    list.hidden = !notes.length;
  }

  // A note from making the example the user's work stays in view when the
  // same action then says something of its own.
  function say(message, tone) {
    const status = $("status");
    if (pendingNote && message !== pendingNote) {
      // The first Undo now brings the earlier work back, so the action's
      // own "Undo …" sentence would point at the wrong thing.
      message = `${message.replace(/\s*Undo [^.]*\.$/, "")} ${pendingNote}`;
      pendingNote = "";
    }
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" ? " status--ok" : ""}`;
    status.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), tone === "warn" ? 15000 : 8000);
  }

  // "Copied" on the button itself for two seconds, where the eye already is.
  function showCopied(b) {
    if (!b.dataset.label) b.dataset.label = b.textContent;
    b.textContent = "Copied";
    clearTimeout(Number(b.dataset.timer));
    b.dataset.timer = String(setTimeout(() => {
      b.textContent = b.dataset.label;
      delete b.dataset.label;
    }, 2000));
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
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  // "1 user story", "2 user stories", "3 requirements".
  function kindCount(kind, n) {
    if (kind === "requirement") return count(n, "requirement");
    return `${n} ${n === 1 ? T.KIND_INFO[kind].one : T.KIND_INFO[kind].many}`;
  }

  function button(text, attrs, disabled, onClick) {
    const b = h("button", { type: "button", ...attrs }, text);
    b.disabled = Boolean(disabled);
    if (onClick) b.addEventListener("click", onClick);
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
  // The project bar (../shared/workspace.js). It works out when to offer
  // Share and Comments from isSample(), and asks for flush() before it
  // switches project or makes a share link. register() returns null when
  // storage is blocked; the tool works the same either way.

  const bar = W && typeof W.register === "function"
    ? W.register(TOOL_ID, {
      items: () => T.commentItems(matrix).map(({ id, label }) => ({ id, label })),
      focusItem,
      isSample: () => sampleShowing,
      flush: flushSave,
    })
    : null;

  function refreshBar() {
    if (bar) bar.refresh();
  }

  // A comment's Go to: the entry's text field in its list, flashed.
  function focusItem(id) {
    const item = T.commentItems(matrix).find((x) => x.id === id);
    const el = item && $(item.target);
    if (el) focusFlash(el, el.closest(".entry"));
  }

  // ---------------------------------------------------------------------------
  // Start. A share link (#share=…) wins and shows a shared copy, then a
  // sample link (#sample=<id>), then saved work, then the example on a first
  // visit. The note starts visible in the page; hide it first and show it
  // again only when there is something to say.
  hideNote();
  start().finally(() => {
    updateUndo();
    refreshBar();
  });

  async function start() {
    if (W && typeof W.hasShare === "function" && W.hasShare()) {
      let shared = null;
      try {
        shared = await W.receiveShare(TOOL_ID);
      } catch (e) {
        shared = null;
      }
      // A link that can't be opened is explained in the project bar.
      if (shared) {
        const m = T.readShared(shared.data);
        if (m) {
          load(m);
          showSample("shared");
          return;
        }
        say("That link doesn't hold a matrix this page can open, so your own work is shown instead.", "warn");
      }
    }
    const first = T.startingPoint(location.hash, storage, T.SAMPLES, DEFAULT_SAMPLE);
    load(first.matrix);
    if (first.from === "example" || first.from === "link") showSample("example");
    else if (first.from === "saved") showNote(NOTE.saved);
    else if (first.from === "damaged") showNote(NOTE.damaged);
  }
})();
