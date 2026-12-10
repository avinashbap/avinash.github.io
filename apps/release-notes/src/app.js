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
 * made. A sample, whether picked, linked to or shown on a first visit, is
 * never saved by itself: the saved work stays as it was until the sample
 * is changed, and then it's kept as a backup and on the Undo list.
 * Anything that throws lines away can be undone with the Undo button.
 *
 * The work belongs to the project chosen in the project bar
 * (../shared/workspace.js). A copy opened from a share link is shown the
 * way a sample is: on screen, not saved until it's changed.
 */
(function () {
  "use strict";

  const N = window.Notes;
  const W = window.AvinashWorkspace || null;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "customer-portal-2-4";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    exampleSaved: "This is an example, so you can see how it works. Your own notes are still saved in this browser.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "The release notes saved in this project couldn't be read, so this starts with an empty list.",
  };

  let work = N.blankWork();
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;   // a sample is on screen and hasn't been changed
  let sharedCopy = false;      // that sample is a copy opened from a share link
  let keptNote = false;        // the next message should say the earlier work was kept
  let bar = null;              // the project bar, when this browser lets the page save
  const storage = N.openStorage(window);
  const undoStack = [];

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of N.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = N.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    const had = hasWork();
    if (had) pushUndo(`loading the sample “${s.label}”`, sampleShowing);
    showSample(s);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up.${N.savedWork(storage) ? " Your own notes are still saved: Back to my work brings them back." : had ? " Undo brings back what you had." : ""}`);
    syncBar();
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToMyWork);

  // Back to an empty list, saved at once, so a reload shows the empty list
  // and not the example. Undo brings the old lines back while the tab is open.
  function startOver() {
    const had = hasWork() || $("paste").value.trim() !== "";
    if (had) record("starting over");
    load(N.blankWork());
    $("paste").value = "";
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    fillDate();
    say(`Started over with an empty list.${had ? " Undo brings back the old one." : ""}`);
    $("paste").focus();
  }

  function backToMyWork() {
    const saved = N.savedWork(storage);
    if (!saved) return hideNote();
    sampleShowing = false;
    sharedCopy = false;
    load(saved);
    $("paste").value = "";
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    say("Your own notes are back.", "ok");
    syncBar();
    $("lines-title").focus();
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

  $("read").addEventListener("click", () => readItems(false));
  $("add-new").addEventListener("click", () => readItems(true));

  // Make the notes replaces the lines; Add new items keeps them and adds
  // only the items that aren't there yet. While an example is showing, "the
  // lines" are the user's own saved work (or a fresh list), not the example.
  // A Fix Version column with one value fills in an empty Version.
  function readItems(addOnly) {
    const mine = ownWork();
    const out = N.parseInput($("paste").value, mine);
    showNotes(out.notes);
    if (!out.items.length) return say(out.notes[0] || "Nothing to read.", "warn");
    if (addOnly && mine.items.length) {
      const res = N.addNewItems(mine, out.items);
      if (!res.added) {
        const why = res.duplicates ? `All ${N.count(res.duplicates, "item")} are already in the list.` : `A release can have up to ${N.MAX_ITEMS} lines.`;
        return say(`Nothing new to add. ${why}`, "warn");
      }
      if (out.release && !res.work.version) res.work.version = out.release;
      bringIn(res.work, `adding ${N.count(res.added, "item")}`, false);
      const skipped = [res.duplicates && `skipped ${N.count(res.duplicates, "item")} already in the list`, res.over && `left out ${res.over} over the limit of ${N.MAX_ITEMS}`].filter(Boolean);
      say(`Added ${N.count(res.added, "new item")}${skipped.length ? `, and ${N.joinList(skipped)}` : ""}. Undo takes them out again.`, "ok");
      const first = $(`line-${res.work.items.length - res.added}`);
      if (first) first.focus();
      return;
    }
    const had = mine.items.length > 0;
    const next = N.normalize(mine);
    next.items = out.items;
    if (out.release && !next.version) next.version = out.release;
    bringIn(next, "replacing the lines", true);
    say(`Read ${N.count(out.items.length, "item")}. Check each line below.${had ? " Undo brings back the lines you had." : ""}`, "ok");
    $("lines-title").focus();
  }

  // The user's own work: what's on screen, or the saved work when an
  // example is showing (a fresh list, dated today, when nothing is saved).
  function ownWork() {
    if (!sampleShowing) return work;
    return N.savedWork(storage) || { ...N.blankWork(), date: N.todayString() };
  }

  // Puts the read items in place as the user's own work, saved at once, with
  // an Undo step back to what the user had. When an example is showing,
  // that's the saved work (kept as a backup when it's replaced); with
  // nothing saved, Undo brings the example back.
  function bringIn(next, label, replacing) {
    flushSave();
    if (sampleShowing) {
      const saved = N.savedWork(storage);
      if (saved && replacing) N.backupWork(storage);
      pushUndo(label, !saved, saved ? JSON.stringify(saved) : undefined);
      if (!saved) undoStack[undoStack.length - 1].clearSaved = true;
      sampleShowing = false;
      sharedCopy = false;
    } else if (hasWork()) pushUndo(label, false);
    load(next, true);
    changed();
    saveNow();
  }

  // Notes such as "Skipped line 4" get a button that selects that line in
  // the paste box.
  function showNotes(notes) {
    const list = $("import-notes");
    list.replaceChildren(...notes.slice(0, 20).map((n) => {
      const m = n.match(/^Skipped line (\d+)/);
      return h("li", null, n, m ? " " : null, m ? h("button", { type: "button", class: "link", "data-line": m[1], "aria-label": `Go to line ${m[1]} of the pasted items` }, `Go to line ${m[1]}`) : null);
    }));
    if (notes.length > 20) list.append(h("li", null, `And ${notes.length - 20} more.`));
    list.hidden = notes.length === 0;
  }

  $("import-notes").addEventListener("click", (e) => {
    const go = e.target.closest("button[data-line]");
    if (!go) return;
    const box = $("paste");
    const lines = box.value.replace(/\r\n?/g, "\n").split("\n");
    const n = Math.min(Number(go.dataset.line), lines.length) - 1;
    const from = lines.slice(0, n).reduce((sum, l) => sum + l.length + 1, 0);
    box.focus();
    box.setSelectionRange(from, from + (lines[n] || "").length);
    box.scrollIntoView({ block: "center" });
  });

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
      const group = N.LABEL[it.category];
      return h("li", { class: `line line--${it.category}`, "data-i": i },
        h("div", { class: "line__cat" },
          h("label", { for: `cat-${i}`, class: "visually-hidden" }, `Group for ${label}`), select),
        h("div", { class: "line__main" },
          h("label", { for: `line-${i}`, class: "visually-hidden" }, `Text of ${label}`), input,
          h("p", { class: "line__orig", id: `orig-${i}` }, it.original ? `${it.ref ? `${it.ref} · ` : ""}From: ${it.original}` : "Added by hand"),
          h("div", { class: "flags", id: `flags-${i}` })),
        h("div", { class: "row-actions" },
          button("↺", { "aria-label": `↺ Rewrite ${label} from the original`, title: "Rewrite from the original", "data-act": "reset", "data-i": i }, !it.original || !it.edited),
          button("↑", { "aria-label": `↑ Move ${label} up within ${group}`, title: `Move up within ${group}`, "data-act": "up", "data-i": i }, N.moveTarget(work, i, -1) < 0),
          button("↓", { "aria-label": `↓ Move ${label} down within ${group}`, title: `Move down within ${group}`, "data-act": "down", "data-i": i }, N.moveTarget(work, i, 1) < 0),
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
    // The group decides which lines ↑ and ↓ move past, so redraw the list.
    renderLines();
    edited();
    $(`cat-${i}`).focus();
  });

  $("lines").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const kind = act.dataset.act;
    if (kind === "del") {
      record(`removing line ${i + 1}`);
      work = N.removeItem(work, i);
      renderLines();
      edited();
      say(`Removed line ${i + 1}. Undo brings it back.`);
      const next = $(`line-${Math.min(i, work.items.length - 1)}`);
      if (next) next.focus();
      else $("add-line").focus();
      return;
    }
    if (kind === "reset") {
      record(`rewriting line ${i + 1}`);
      work = N.resetText(work, i);
      renderLines();
      edited();
      say(`Line ${i + 1} is back to the rewritten original. Undo brings back your edit.`);
      $(`line-${i}`).focus();
      return;
    }
    if (kind === "ok") {
      record(`marking line ${i + 1} as not technical`);
      work = N.markNotTechnical(work, i);
      edited();
      say(`Line ${i + 1} is no longer flagged as technical.`);
      $(`line-${i}`).focus();
      return;
    }
    const by = kind === "up" ? -1 : 1;
    const j = N.moveTarget(work, i, by);
    if (j < 0) return;
    record(`moving line ${i + 1}`);
    work = N.moveItem(work, i, by);
    renderLines();
    edited();
    const again = document.querySelector(`button[data-act="${kind}"][data-i="${j}"]`);
    if (again && !again.disabled) again.focus();
    else $(`line-${j}`).focus();
  });

  // ---------------------------------------------------------------------------
  // Flags, preview, export

  function refresh() {
    const flagged = [];
    work.items.forEach((it, i) => {
      const box = $(`flags-${i}`);
      if (!box) return;
      const words = N.technicalFlags(it, work.audience);
      const parts = [];
      if (words.length) {
        flagged.push(i);
        parts.push(h("span", { class: "flag-row" },
          h("span", { class: "flag flag--warning" }, `Looks technical: ${words.join(", ")}`),
          h("button", { type: "button", class: "link small-link", "data-act": "ok", "data-i": i, "aria-label": `Not technical: stop flagging line ${i + 1}` }, "Not technical")));
      }
      if (!it.text) parts.push(h("span", { class: "flag flag--info" }, "Empty, so it's left out"));
      if (it.category === "internal" && !N.sections(work).some((s) => s.category === "internal")) parts.push(h("span", { class: "flag flag--info" }, "Hidden from customers"));
      box.replaceChildren(...parts);
      box.closest(".line").classList.toggle("has-warning", words.length > 0);
    });
    $("check-status").textContent = N.summaryLine(work);
    $("check-status").className = `check-status${work.items.length ? (flagged.length ? " check-status--warn" : " check-status--ok") : ""}`;
    $("next-flag").hidden = flagged.length === 0;
    renderPreview();
    renderExport();
  }

  // Goes to the next line flagged as technical, after the one being edited.
  $("next-flag").addEventListener("click", () => {
    const flagged = work.items.map((it, i) => (N.technicalFlags(it, work.audience).length ? i : -1)).filter((i) => i >= 0);
    if (!flagged.length) return;
    const now = document.activeElement && document.activeElement.classList.contains("line-input") ? Number(document.activeElement.dataset.i) : -1;
    const i = flagged.find((x) => x > now) ?? flagged[0];
    const input = $(`line-${i}`);
    input.scrollIntoView({ block: "center" });
    input.focus();
  });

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

  // The box shows what Copy copies. The download is made from the same
  // notes by N.exportFile: a whole web page for HTML, and a CSV with a
  // byte order mark for Excel.
  const SHOW = { md: N.toMarkdown, txt: N.toPlainText, html: N.toHTML, csv: N.toCSV };

  function renderExport() {
    $("export").value = SHOW[$("format").value](work);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flash(btn);
      say("Copied.", "ok");
    });
  });

  // Headings and bullets for Word, Outlook, Confluence, Jira and Teams,
  // with plain text for anything else.
  $("copy-formatted").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const html = N.toClipboardHTML(work);
    const text = N.toClipboardText(work);
    const plain = () => copyText(text, () => {
      flash(btn);
      say("Copied as plain text; your browser can't copy formatting.", "ok");
    });
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return plain();
    const item = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) });
    navigator.clipboard.write([item]).then(() => {
      flash(btn);
      say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.", "ok");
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

  $("download").addEventListener("click", () => {
    const f = N.exportFile(work, $("format").value);
    const blob = new Blob([f.text], { type: f.type });
    const a = h("a", { href: URL.createObjectURL(blob), download: f.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(`Downloaded ${f.name}.`, "ok");
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // State

  // keepNotes leaves the import notes on screen after an import.
  function load(next, keepNotes) {
    work = N.normalize(next);
    for (const id of ["title", "version", "date", "intro"]) $(id).value = work[id];
    document.querySelectorAll('input[name="audience"]').forEach((r) => (r.checked = r.value === work.audience));
    $("show-internal").checked = work.showInternal;
    $("you-can-now").checked = work.youCanNow;
    if (!keepNotes) showNotes([]);
    renderLines();
  }

  // Shows a sample, dated from today, without saving it.
  function showSample(s) {
    load(N.fromSample(s, N.todayString()));
    $("paste").value = s.input;
    sampleShowing = true;
    sharedCopy = false;
    showSampleNote();
  }

  // Shows notes from a share link the way a sample is shown: not saved
  // until they're changed. The project bar offers to save them.
  function showShared(next) {
    load(next);
    $("paste").value = "";
    sampleShowing = true;
    sharedCopy = true;
    showSampleNote();
  }

  function showSampleNote() {
    const mine = Boolean(N.savedWork(storage));
    showNote(sharedCopy ? NOTE.shared : mine ? NOTE.exampleSaved : NOTE.example);
    $("state-note-back").hidden = !mine;
  }

  // An empty release date is today's, on screen. It's saved with the next change.
  function fillDate() {
    if (work.date) return;
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    work.date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    $("date").value = work.date;
    refresh();
  }

  function edited() {
    refresh();
    changed();
  }

  // The notes have been changed by the user: hide the note, drop a sample
  // link from the address (so a reload shows this work, not the sample)
  // and save shortly. A changed sample becomes the user's work; the work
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
    const earlier = N.backupWork(storage);
    if (!earlier) return false;
    pushUndo("turning the example into your work", false, JSON.stringify(earlier), "Your earlier work is back.");
    keptNote = true;
    return true;
  }

  // Called just before a change made with a button, so Undo can go back to
  // the notes as they are now.
  function record(label) {
    adopt();
    pushUndo(label, false);
  }

  // Anything worth keeping on screen. The release date alone doesn't count,
  // because an empty list gets today's date.
  function hasWork() {
    return !N.isBlankWork({ ...work, date: "" });
  }

  function pushUndo(label, sample, json, done) {
    const snap = json || JSON.stringify(work);
    const top = undoStack[undoStack.length - 1];
    // A sample step remembers whether it was a shared copy, so Undo says so.
    const shared = Boolean(sample) && sharedCopy;
    // The same notes twice in a row are one step, with the newer wording.
    if (top && top.json === snap) return Object.assign(top, { label, sample: Boolean(sample), shared, done });
    undoStack.push({ label, json: snap, sample: Boolean(sample), shared, done });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // Saves, and tells My workspace the release's name and a short count.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (N.saveWork(storage, work) && W) W.saved(N.TOOL_ID, N.workInfo(work));
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  function forgetSaved() {
    try {
      if (storage) storage.removeItem(N.STORAGE_KEY);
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
  // A comment can be about a group or a line; Go to puts the cursor there.

  function focusItem(id) {
    const it = N.commentItems(work).find((x) => x.id === id);
    if (!it) return;
    let el;
    if (it.index >= 0) el = $(`line-${it.index}`);
    else {
      const i = work.items.findIndex((x) => x.category === it.group);
      el = i >= 0 ? $(`cat-${i}`) : $("lines-title");
    }
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
  }

  // The bar looks again after clicks and edits; this is for changes made in code.
  function syncBar() {
    if (bar) bar.refresh();
  }

  if (W) {
    bar = W.register(N.TOOL_ID, {
      items: () => N.commentItems(work),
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
    const start = N.startingPoint(location.hash, storage, N.SAMPLES, DEFAULT_SAMPLE, N.todayString(), link ? link.data : null);
    const sample = start.sampleId && N.SAMPLES.find((s) => s.id === start.sampleId);
    if (start.from === "shared") showShared(start.work);
    else if (sample) showSample(sample);
    else load(start.work);
    if (start.from === "saved") showNote(NOTE.saved);
    if (start.from === "damaged") showNote(NOTE.damaged);
    if (link && start.from !== "shared") say("That share link doesn't hold release notes this page can read, so it wasn't opened.", "warn");
    fillDate();
    syncBar();
  }

  hideNote();
  if (W && W.hasShare()) W.receiveShare(N.TOOL_ID).then(begin, () => begin(null));
  else begin(null);
})();
