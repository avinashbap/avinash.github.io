/*
 * The page: reads pasted items, shows each line with its group so it can
 * be edited, builds the preview and fills in the export. Everything on
 * screen is built with DOM methods and textContent, never innerHTML,
 * because pasted rows are untrusted text.
 *
 * The list is rebuilt only after structural changes (an import, a line
 * added, moved or removed). Typing in a line updates it in place, so focus
 * is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const N = window.Notes;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "customer-portal-2-4";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const FORMATS = {
    md: { make: N.toMarkdown, ext: "md", type: "text/markdown" },
    txt: { make: N.toPlainText, ext: "txt", type: "text/plain" },
    html: { make: N.toHTML, ext: "html", type: "text/plain" },
    csv: { make: N.toCSV, ext: "csv", type: "text/csv" },
  };

  let work = N.blankWork();
  let saveTimer = null;
  let statusTimer = null;
  const storage = N.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of N.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = N.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(N.fromSample(s));
    $("paste").value = s.input;
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own notes come back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(N.blankWork());
    $("paste").value = "";
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with an empty list.");
    $("paste").focus();
  }

  $("read").addEventListener("click", () => {
    const out = N.parseInput($("paste").value, work);
    showNotes(out.notes);
    if (!out.items.length) return say(out.notes[0] || "Nothing to read.", "warn");
    const next = N.normalize(work);
    next.items = out.items;
    load(next);
    changed();
    say(`Read ${N.count(out.items.length, "item")}. Check each line below.`, "ok");
    $("lines-title").focus();
  });

  function showNotes(notes) {
    const list = $("import-notes");
    list.replaceChildren(...notes.slice(0, 20).map((n) => h("li", null, n)));
    if (notes.length > 20) list.append(h("li", null, `And ${notes.length - 20} more.`));
    list.hidden = notes.length === 0;
  }

  // ---------------------------------------------------------------------------
  // Settings

  for (const id of ["title", "version", "date", "intro"]) {
    $(id).addEventListener("input", (e) => {
      work[id] = e.target.value;
      edited();
    });
  }

  document.querySelectorAll('input[name="audience"]').forEach((r) => r.addEventListener("change", (e) => {
    work.audience = e.target.value;
    renderLines();
    edited();
  }));

  $("show-internal").addEventListener("change", (e) => {
    work.showInternal = e.target.checked;
    edited();
  });

  $("you-can-now").addEventListener("change", (e) => {
    work = N.setYouCanNow(work, e.target.checked);
    renderLines();
    edited();
  });

  // ---------------------------------------------------------------------------
  // Lines

  $("add-line").addEventListener("click", () => {
    if (work.items.length >= N.MAX_ITEMS) return say(`A release can have up to ${N.MAX_ITEMS} lines.`, "warn");
    work = N.addItem(work, "new");
    renderLines();
    edited();
    const inputs = document.querySelectorAll(".line-input");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function renderLines() {
    const list = $("lines");
    if (!work.items.length) {
      list.replaceChildren(h("li", { class: "empty" }, "No lines yet. Paste your items above and press Make the notes, or add a line."));
      return refresh();
    }
    list.replaceChildren(...work.items.map((it, i) => {
      const n = i + 1;
      const select = h("select", { id: `cat-${i}`, class: "cat-select", "data-i": i });
      for (const c of N.CATEGORIES) select.append(h("option", { value: c }, N.LABEL[c]));
      select.value = it.category;
      const input = h("input", { type: "text", id: `line-${i}`, class: "line-input", "data-i": i, autocomplete: "off", placeholder: "Write the line a reader will see", "aria-describedby": `flags-${i} orig-${i}` });
      input.value = it.text;
      const label = it.ref ? `line ${n} (${it.ref})` : `line ${n}`;
      return h("li", { class: `line line--${it.category}`, "data-i": i },
        h("div", { class: "line__cat" },
          h("label", { for: `cat-${i}`, class: "visually-hidden" }, `Group for ${label}`), select),
        h("div", { class: "line__main" },
          h("label", { for: `line-${i}`, class: "visually-hidden" }, `Text of ${label}`), input,
          h("p", { class: "line__orig", id: `orig-${i}` }, it.original ? `${it.ref ? `${it.ref} · ` : ""}From: ${it.original}` : "Added by hand"),
          h("div", { class: "flags", id: `flags-${i}` })),
        h("div", { class: "row-actions" },
          button("↺", { "aria-label": `↺ Rewrite ${label} from the original`, title: "Rewrite from the original", "data-act": "reset", "data-i": i }, !it.original || !it.edited),
          button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "up", "data-i": i }, i === 0),
          button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "down", "data-i": i }, i === work.items.length - 1),
          button("×", { "aria-label": `× Remove ${label}`, title: "Remove this line", class: "delete", "data-act": "del", "data-i": i })));
    }));
    refresh();
  }

  $("lines").addEventListener("input", (e) => {
    const input = e.target.closest(".line-input");
    if (!input) return;
    const i = Number(input.dataset.i);
    work = N.setText(work, i, input.value);
    const reset = document.querySelector(`button[data-act="reset"][data-i="${i}"]`);
    if (reset) reset.disabled = !work.items[i].original;
    edited();
  });

  $("lines").addEventListener("change", (e) => {
    const select = e.target.closest(".cat-select");
    if (!select) return;
    const i = Number(select.dataset.i);
    work = N.setCategory(work, i, select.value);
    $(`line-${i}`).value = work.items[i].text;
    select.closest(".line").className = `line line--${work.items[i].category}`;
    edited();
  });

  $("lines").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const kind = act.dataset.act;
    if (kind === "del") {
      work = N.removeItem(work, i);
      renderLines();
      edited();
      say(`Removed line ${i + 1}.`);
      const next = $(`line-${Math.min(i, work.items.length - 1)}`);
      if (next) next.focus();
      else $("add-line").focus();
      return;
    }
    if (kind === "reset") {
      work = N.resetText(work, i);
      renderLines();
      edited();
      say(`Line ${i + 1} is back to the rewritten original.`);
      $(`line-${i}`).focus();
      return;
    }
    work = N.moveItem(work, i, kind === "up" ? -1 : 1);
    renderLines();
    edited();
    const j = i + (kind === "up" ? -1 : 1);
    const again = document.querySelector(`button[data-act="${kind}"][data-i="${j}"]`);
    if (again && !again.disabled) again.focus();
    else $(`line-${j}`).focus();
  });

  // ---------------------------------------------------------------------------
  // Flags, preview, export

  function refresh() {
    work.items.forEach((it, i) => {
      const box = $(`flags-${i}`);
      if (!box) return;
      const words = N.technicalFlags(it, work.audience);
      const parts = [];
      if (words.length) parts.push(h("span", { class: "flag flag--warning" }, `Looks technical: ${words.join(", ")}`));
      if (!it.text) parts.push(h("span", { class: "flag flag--info" }, "Empty, so it's left out"));
      if (it.category === "internal" && !N.sections(work).some((s) => s.category === "internal")) parts.push(h("span", { class: "flag flag--info" }, "Hidden from customers"));
      box.replaceChildren(...parts);
      box.closest(".line").classList.toggle("has-warning", words.length > 0);
    });
    $("check-status").textContent = N.summaryLine(work);
    $("check-status").className = `check-status${work.items.length ? (N.counts(work).technical ? " check-status--warn" : " check-status--ok") : ""}`;
    renderPreview();
    renderExport();
  }

  function renderPreview() {
    const box = $("preview");
    const parts = [h("h3", { class: "preview__title" }, N.heading(work))];
    const intro = N.intro(work);
    if (intro) parts.push(h("p", null, intro));
    const secs = N.sections(work);
    for (const s of secs) parts.push(h("h4", null, s.label), h("ul", null, ...s.lines.map((l) => h("li", null, l))));
    if (!secs.length) parts.push(h("p", { class: "empty" }, "Nothing to announce yet."));
    const hidden = N.hiddenCount(work);
    if (hidden) parts.push(h("p", { class: "small no-print" }, `${N.count(hidden, "internal line")} hidden. Tick “Include internal items” to show them.`));
    box.replaceChildren(...parts);
  }

  function renderExport() {
    $("export").value = FORMATS[$("format").value].make(work);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", () => {
    const text = $("export").value;
    const done = () => say("Copied.", "ok");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(done));
    else fallbackCopy(done);
  });

  function fallbackCopy(done) {
    $("export").select();
    document.execCommand("copy");
    done();
  }

  $("download").addEventListener("click", () => {
    const f = FORMATS[$("format").value];
    const blob = new Blob([$("export").value], { type: f.type });
    const name = slug([work.title, work.version].join(" ")) || "release-notes";
    const a = h("a", { href: URL.createObjectURL(blob), download: `${name}.${f.ext === "html" ? "html.txt" : f.ext}` });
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
    work = N.normalize(next);
    for (const id of ["title", "version", "date", "intro"]) $(id).value = work[id];
    document.querySelectorAll('input[name="audience"]').forEach((r) => (r.checked = r.value === work.audience));
    $("show-internal").checked = work.showInternal;
    $("you-can-now").checked = work.youCanNow;
    showNotes([]);
    renderLines();
  }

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
    N.saveWork(storage, work);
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
  const start = N.startingPoint(location.hash, storage, N.SAMPLES, DEFAULT_SAMPLE);
  load(start.work);
  const sample = start.sampleId && N.SAMPLES.find((s) => s.id === start.sampleId);
  if (sample) $("paste").value = sample.input;
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
