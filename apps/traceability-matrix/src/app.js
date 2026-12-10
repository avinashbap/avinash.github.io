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
 * made (src/storage.js). A first visit opens a sample as a worked example,
 * which isn't saved until it's changed.
 */
(function () {
  "use strict";

  const T = window.Trace;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "customer-account";
  const SAVE_DELAY = 400;
  const LIST_KINDS = ["requirement", ...T.KINDS];
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };

  let matrix = T.blankMatrix();
  let analysis = T.analyze(matrix);
  let saveTimer = null;
  let statusTimer = null;
  const storage = T.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of T.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = T.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.matrix);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the ${s.label.toLowerCase()} sample.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    if (hasWork() && !window.confirm("Clear the whole matrix and start over?")) return;
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    load(T.blankMatrix());
    saveNow();
    say("Cleared. Add your first requirement.");
    $("name").focus();
  }

  $("paste-toggle").addEventListener("click", () => setPasteOpen($("paste-panel").hidden));
  $("paste-cancel").addEventListener("click", () => setPasteOpen(false));

  function setPasteOpen(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
    else $("paste-toggle").focus();
  }

  $("paste-import").addEventListener("click", () => {
    const kind = $("paste-kind").value;
    const parsed = T.parseEntries($("paste").value, kind);
    if (!parsed.rows.length) {
      say("There were no rows to add. Paste some rows first.", "warn");
      return;
    }
    const result = T.importEntries(matrix, kind, parsed);
    matrix = result.matrix;
    if (T.OPTIONAL_KINDS.includes(kind)) matrix.extras[kind] = true;
    $("paste").value = "";
    setPasteOpen(false);
    showNotes(result.notes);
    renderAll();
    changed();
    const label = kind === "requirement" ? "requirement" : T.KIND_INFO[kind].one;
    say(`Added ${count(result.added, label)}${result.updated ? `, updated ${result.updated}` : ""}.`, "ok");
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
      const text = h("input", { type: "text", class: "entry-text", "aria-label": `Text of ${word} ${entry.id}`, autocomplete: "off", placeholder: `Describe the ${word}` });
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
    matrix = T.moveEntry(matrix, kind, id, step);
    renderList(kind);
    changed();
    refresh();
    const row = [...$(`list-${kind}`).children].find((r) => r.dataset.id === id);
    if (row) row.querySelector(step < 0 ? "button" : "button:nth-child(2)").focus();
  }

  function remove(kind, id) {
    const links = matrix.links.filter((l) => (kind === "requirement" ? T.sameId(l.req, id) : l.kind === kind && T.sameId(l.item, id))).length;
    matrix = T.removeEntry(matrix, kind, id);
    renderList(kind);
    changed();
    refresh();
    say(`Removed ${id}${links ? ` and its ${count(links, "link")}` : ""}.`);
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
    finding(issues, a.noStory, "requirement", "with no user story", "Nothing says how these will be built", "error");
    finding(issues, a.noTest, "requirement", "with no test", "Nothing checks these work", "error");
    for (const k of T.OPTIONAL_KINDS) finding(issues, a.missing[k], "requirement", `with no ${T.KIND_INFO[k].one}`, "", "warning");
    for (const k of a.kinds) {
      finding(issues, a.orphans[k], T.KIND_INFO[k].one, "that traces to no requirement", "Extra work, or a requirement missing from the list", "warning");
    }
    if (!issues.children.length) box.append(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every requirement has a story and a test, and everything traces to a requirement."));
    else box.append(issues);
  }

  function stat(value, label) {
    return h("li", { class: "stat" }, h("span", { class: "stat__value" }, value), h("span", { class: "stat__label" }, label));
  }

  function finding(list, ids, word, what, why, level) {
    if (!ids.length) return;
    const noun = ids.length === 1 ? word : word === "user story" ? "user stories" : `${word}s`;
    const verb = what.startsWith("that") && ids.length > 1 ? what.replace("traces", "trace") : what;
    list.append(h("li", { class: `issue issue--${level}` },
      h("p", { class: "issue__title" }, `${ids.length} ${noun} ${verb}`),
      h("p", { class: "issue__text" }, [ids.join(", "), why].filter(Boolean).join(". ") + ".")));
  }

  // ---------------------------------------------------------------------------
  // Export

  $("format").addEventListener("change", renderExport);
  $("copy").addEventListener("click", () => copyText($("export").value, () => say("Copied.", "ok")));
  $("download").addEventListener("click", () => {
    const md = $("format").value === "md";
    const blob = new Blob([$("export").value], { type: md ? "text/markdown" : "text/csv" });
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

  function changed() {
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    T.saveWork(storage, matrix);
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  function hasWork() {
    return !T.isBlankWork(matrix);
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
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
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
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
  // Start. A sample link (#sample=<id>) wins, then saved work, then the
  // example on a first visit. The note starts visible in the page; hide it
  // first and show it again only when there is something to say.
  hideNote();
  const start = T.startingPoint(location.hash, storage, T.SAMPLES, DEFAULT_SAMPLE);
  load(start.matrix);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
