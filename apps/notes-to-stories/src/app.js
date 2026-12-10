/*
 * The page: holds the notes and the items found in them, draws the item
 * cards, and fills in the export. Everything on screen is built with DOM
 * methods and textContent, never innerHTML, because pasted notes are
 * untrusted text.
 *
 * Typing in a card only updates that item and the export, so focus is never
 * lost. Cards are redrawn only after a structural change: sorting the notes,
 * a type change, a merge, a delete or an undo.
 *
 * Work is saved in this browser shortly after each change (src/storage.js).
 * A first visit opens a sample as a worked example. A sample is never saved
 * by itself: only once it's edited, and then the work saved before it is
 * kept in a backup and on the undo stack, so nothing is lost.
 */
(function () {
  "use strict";

  const N = window.NotesToStories;
  // Shared with the other tools (../shared/). A copy of this folder on its
  // own works without it: there's just no Next step box.
  const H = window.AvinashHandoff || null;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "returns-workshop";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const ADOPTED = "This example is now your work. Your earlier work is kept: Undo brings it back.";
  const COPIED_FOR = 2000;
  const GROUP_HINT = {
    story: "Lines where someone needs, wants or must have something.",
    decision: "Lines that say decided or agreed.",
    action: "Lines like “Sam to …”, “Action:” or “TODO”.",
    question: "Lines with a question mark, TBD or not sure.",
    note: "Lines that didn't match anything. They're left out of the export.",
  };

  let work = N.blankWork();
  let nextId = 1;
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;   // true while an unedited sample is on screen
  let adoptNote = "";          // added to the next status message, see adoptSample
  const storage = N.openStorage(window);
  const undoStack = [];

  for (const s of N.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  if (!N.hasBacklog) $("format").querySelector('option[value="backlog"]').remove();
  $("next-step").hidden = !H;

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is edited.
  $("sample").addEventListener("change", (e) => {
    const s = N.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    // An unedited sample isn't the user's work, so replacing it needs no undo step.
    const had = hasWork() && !sampleShowing;
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`);
    load(N.workFromSample(s));
    history.replaceState(null, "", `#sample=${s.id}`);
    showSample();
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back your work." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToMyWork);

  // Back to empty notes, saved at once, so a reload shows them and not the
  // example. Undo brings the old work back while the tab is open. An unedited
  // sample isn't the user's work, so it gets no undo step, but the work saved
  // before it does, since the empty notes are saved over it.
  function startOver() {
    const wasSample = sampleShowing;
    sampleShowing = false;
    const had = hasWork() && !wasSample;
    if (had) pushUndo("starting over");
    const kept = wasSample && keepEarlier("starting over");
    // Starting over from an example with no earlier work: Undo brings the
    // example back, still unsaved.
    if (wasSample && !kept && hasWork()) addUndo("starting over", JSON.stringify(work), true);
    load(N.blankWork());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over with empty notes.${had ? " Undo brings back the old ones." : kept ? " Your earlier work is kept: Undo brings it back." : wasSample ? " Undo brings back the example." : ""}`);
    $("notes").focus();
  }

  // Leaves the sample unedited and opens the work saved in this browser.
  function backToMyWork() {
    const mine = N.savedWork(storage);
    if (!mine) return;
    sampleShowing = false;
    load(mine);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    say("Back to your work.");
    $("notes").focus();
  }

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    if (last.sample) {
      // The example comes back as it was: on screen, not saved.
      load(JSON.parse(last.json));
      showSample();
      $("undo").disabled = undoStack.length === 0;
      say(`Undid ${last.label}. The example is back; it isn't saved.`);
      return;
    }
    // What comes back is the user's own work, never a sample to keep apart.
    sampleShowing = false;
    load(JSON.parse(last.json));
    $("undo").disabled = undoStack.length === 0;
    changed();
    say(`Undid ${last.label}.`);
  });

  $("title").addEventListener("input", () => {
    work.title = $("title").value;
    changed();
  });
  $("notes").addEventListener("input", () => {
    work.notes = $("notes").value;
    changed();
  });
  $("roles").addEventListener("input", () => {
    work.roles = $("roles").value;
    changed();
  });

  $("sort").addEventListener("click", () => {
    if (!work.notes.trim()) {
      say("Paste or type some notes first.", true);
      $("notes").focus();
      return;
    }
    if (work.items.length) pushUndo("sorting the notes again");
    work.items = N.parseNotes(work.notes, roles()).map(withId);
    renderItems();
    changed();
    const c = N.counts(work.items);
    say(`Found ${c.story} ${plural(c.story, "story", "stories")}, ${c.decision} ${plural(c.decision, "decision")}, ${c.action} ${plural(c.action, "action item")} and ${c.question} ${plural(c.question, "question")}.`);
    $("items-title").focus();
  });

  $("add-item").addEventListener("click", () => {
    pushUndo("adding an item");
    const item = withId(N.makeItem("story", "", roles()));
    item.goal = "";
    work.items.push(item);
    renderItems();
    changed();
    focusField(item.id, "role");
  });

  $("format").addEventListener("change", renderExport);
  // The backlog CSV's target is remembered with the work. On an example
  // it's only saved once the example becomes your work.
  $("backlog-target").addEventListener("change", () => {
    work.backlog = $("backlog-target").value;
    renderExport();
    if (!sampleShowing) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, SAVE_DELAY);
    }
  });
  // The copied text is the preview as shown: a CSV copy has no byte order
  // mark, which only the downloaded file needs.
  $("copy").addEventListener("click", async () => {
    const text = $("export").value;
    try {
      await navigator.clipboard.writeText(text);
      copied($("copy"), "Copied.");
    } catch (e) {
      $("export").select();
      say("Your browser blocked copying. The text is selected: press Ctrl+C or Cmd+C.", true);
    }
  });

  // HTML and plain text together, so Word, Outlook, Confluence, Jira and
  // Teams keep the headings, lists and bold, and Excel pastes a table into
  // columns. Browsers that can't do that get the plain text.
  $("copy-formatted").addEventListener("click", async () => {
    const btn = $("copy-formatted");
    const f = N.formatted(work.items, exportTitle(), $("format").value, work.backlog);
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([f.html], { type: "text/html" }),
          "text/plain": new Blob([f.text], { type: "text/plain" }),
        })]);
        copied(btn, "Copied with formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.");
        return;
      } catch (e) {
        // Falls through to plain text.
      }
    }
    try {
      await navigator.clipboard.writeText(f.text);
      copied(btn, "Copied as plain text; your browser can't copy formatting.");
    } catch (e) {
      $("export").select();
      say("Your browser blocked copying. The text is selected: press Ctrl+C or Cmd+C.", true);
    }
  });

  $("download").addEventListener("click", () => {
    const format = $("format").value;
    const file = N.downloadFile($("export").value, format, format === "backlog" ? `${fileName()}-${work.backlog}` : fileName());
    const blob = new Blob([file.body], { type: file.type });
    const a = h("a", { href: URL.createObjectURL(blob), download: file.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(`Downloaded ${file.name}.`);
  });

  // The fix for a line left out of the export is its type, so this goes to
  // the first Other note's Type list.
  $("export-note-go").addEventListener("click", () => {
    const first = work.items.find((i) => i.type === "note");
    if (first) goTo(`${first.id}-type`);
  });

  window.addEventListener("pagehide", flushSave);

  // Next step: the stories go to another tool in this browser.
  for (const to of ["story-checker", "story-map", "prioritization"]) {
    $(`send-${to}`).addEventListener("click", () => {
      const payload = N.handoffPayload(to, work.items, exportTitle());
      if (!payload) return;
      // Your latest typing is saved first, so it's here when you come back.
      flushSave();
      if (!H.send(payload)) say(`${H.TOOL_NAMES[to]} couldn't be opened from here: this browser is blocking the storage a hand-off needs. Copy the export instead.`, true);
    });
  }

  // ---------------------------------------------------------------------------

  function roles() {
    const r = N.parseRoles(work.roles);
    return r.length ? r : N.DEFAULT_ROLES;
  }

  function withId(item) {
    item.id = `i${nextId++}`;
    return item;
  }

  // Puts work on screen. It leaves the undo stack alone, so the steps
  // pushed just before (start over, a sample, an undo) still work.
  function load(w) {
    work = N.normalizeWork(w);
    nextId = 1;
    for (const it of work.items) withId(it);
    $("title").value = work.title;
    $("notes").value = work.notes;
    $("roles").value = work.roles;
    $("backlog-target").value = work.backlog;
    renderItems();
    renderExport();
  }

  function renderItems() {
    const box = $("items");
    box.replaceChildren();
    $("items-empty").hidden = work.items.length > 0;
    for (const type of N.TYPES) {
      const list = work.items.filter((i) => i.type === type);
      if (!list.length) continue;
      const titleId = `group-${type}`;
      const section = h("section", { class: `group group--${type}`, "aria-labelledby": titleId },
        h("h3", { id: titleId }, `${groupName(type)} (${list.length})`),
        h("p", { class: "hint" }, GROUP_HINT[type]));
      const ol = h("ol", { class: "cards" });
      list.forEach((item, n) => ol.append(card(item, n, list)));
      section.append(ol);
      box.append(section);
    }
    renderCounts();
  }

  function groupName(type) {
    return { story: "User stories", decision: "Decisions", action: "Action items", question: "Open questions", note: "Other notes" }[type];
  }

  function card(item, n, list) {
    const id = item.id;
    const li = h("li", { class: "card", id: `card-${id}` });
    const label = `${N.TYPE_LABELS[item.type]} ${n + 1}`;

    const typeSel = h("select", { id: `${id}-type` });
    for (const t of N.TYPES) {
      const o = h("option", { value: t }, N.TYPE_LABELS[t]);
      if (t === item.type) o.selected = true;
      typeSel.append(o);
    }
    typeSel.addEventListener("change", () => {
      pushUndo("a type change");
      const i = work.items.findIndex((x) => x.id === id);
      work.items[i] = N.reclassify(work.items[i], typeSel.value, roles());
      renderItems();
      changed();
      say(`Moved it to ${groupName(typeSel.value)}.`);
      $(`${id}-type`).focus();
    });

    const head = h("div", { class: "card-head" },
      h("span", { class: "card-label" }, label),
      h("span", { class: "inline-field" }, h("label", { for: `${id}-type` }, "Type"), typeSel));

    const body = h("div", { class: "card-body" });
    if (item.type === "story") {
      body.append(field(item, "role", "As a", "role, for example customer"),
        field(item, "goal", "I want", "what they want to do or have"),
        field(item, "benefit", "so that", "why it matters"));
      body.append(h("p", { class: "preview-line", id: `${id}-preview` }, N.storyText(item)));
    } else if (item.type === "action") {
      body.append(field(item, "owner", "Who", "a name"), field(item, "text", "Does what", "the task"));
    } else {
      body.append(field(item, "text", "Text", ""));
    }
    const miss = h("p", { class: "missing", id: `${id}-missing` });
    body.append(miss);
    showMissing(item, miss);

    const actions = h("div", { class: "card-actions" });
    if (n > 0) {
      const merge = h("button", { type: "button", "aria-label": `Merge with the one above, ${label}` }, "Merge with the one above");
      merge.addEventListener("click", () => {
        pushUndo("a merge");
        const above = list[n - 1];
        const ai = work.items.findIndex((x) => x.id === above.id);
        work.items[ai] = N.mergeItems(work.items[ai], item);
        work.items = work.items.filter((x) => x.id !== id);
        renderItems();
        changed();
        say("Merged. Undo splits them again.");
        $(`${above.id}-type`).focus();
      });
      actions.append(merge);
    }
    const del = h("button", { type: "button", "aria-label": `Delete ${label}` }, "Delete");
    del.addEventListener("click", () => {
      pushUndo("a delete");
      const i = work.items.findIndex((x) => x.id === id);
      work.items.splice(i, 1);
      renderItems();
      changed();
      say("Deleted. Undo brings it back.");
      const next = work.items[i] || work.items[i - 1];
      if (next) $(`${next.id}-type`).focus();
      else $("items-title").focus();
    });
    actions.append(del);

    li.append(head, body, actions);
    return li;
  }

  function field(item, key, labelText, placeholder) {
    const id = `${item.id}-${key}`;
    const input = h("input", { type: "text", id, autocomplete: "off", placeholder: placeholder || null });
    input.value = item[key];
    input.addEventListener("input", () => {
      item[key] = input.value;
      const p = $(`${item.id}-preview`);
      if (p) p.textContent = N.storyText(item);
      showMissing(item, $(`${item.id}-missing`));
      renderCounts();
      changed();
    });
    return h("div", { class: `field field--${key}` }, h("label", { for: id }, labelText), input);
  }

  // "Still to fill in: role and benefit." with a button to the first gap.
  function showMissing(item, el) {
    const miss = N.missingParts(item);
    el.replaceChildren();
    el.hidden = !miss.length;
    if (!miss.length) return;
    const go = h("button", { type: "button", "aria-label": `Go to ${miss[0]}, ${cardLabel(item)}` }, `Go to ${miss[0]}`);
    go.addEventListener("click", () => goTo(`${item.id}-${miss[0]}`));
    el.append(`Still to fill in: ${joinList(miss)}. `, go);
  }

  function cardLabel(item) {
    const list = work.items.filter((i) => i.type === item.type);
    return `${N.TYPE_LABELS[item.type]} ${list.indexOf(item) + 1}`;
  }

  function focusField(id, key) {
    const el = $(`${id}-${key}`);
    if (el) el.focus();
  }

  // Scrolls to a field and puts the cursor in it.
  function goTo(id) {
    const el = $(id);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
  }

  function renderCounts() {
    const c = N.counts(work.items);
    const gapItem = work.items.find((i) => N.missingParts(i).length);
    const gaps = work.items.filter((i) => N.missingParts(i).length).length;
    const box = $("counts");
    box.replaceChildren();
    if (!work.items.length) return;
    box.append(`${c.story} ${plural(c.story, "story", "stories")}, ${c.decision} ${plural(c.decision, "decision")}, ${c.action} ${plural(c.action, "action item")}, ${c.question} ${plural(c.question, "open question")}. ${gaps ? `${gaps} still ${gaps === 1 ? "has" : "have"} a [placeholder] to fill in.` : "Nothing left to fill in."}`);
    if (gapItem) {
      const go = h("button", { type: "button" }, "Go to the first one");
      go.addEventListener("click", () => goTo(`${gapItem.id}-${N.missingParts(gapItem)[0]}`));
      box.append(" ", go);
    }
  }

  function exportTitle() {
    return work.title.trim() || "Meeting notes";
  }

  function renderExport() {
    const f = $("format").value;
    const title = exportTitle();
    $("export").value = f === "csv" ? N.toCSV(work.items) : f === "backlog" ? N.toBacklogCSV(work.items, work.backlog)
      : f === "txt" ? N.toPlainText(work.items, title) : N.toMarkdown(work.items, title);
    $("backlog-for").hidden = f !== "backlog";
    // Say what the export leaves out, rather than drop it silently.
    const out = N.leftOut(work.items, f);
    const parts = [];
    if (out.notes) parts.push(`${out.notes} ${plural(out.notes, "line")} left out of the export: ${out.notes === 1 ? "it's" : "they're"} under Other notes. Change the type to include ${out.notes === 1 ? "it" : "them"}.`);
    if (out.orphans) parts.push(`${out.orphans} ${plural(out.orphans, "decision or question", "decisions and questions")} left out of the CSV: ${out.orphans === 1 ? "it goes" : "they go"} in the Notes column of a story or task row, and there are none.`);
    if (out.skipped) parts.push(`${out.skipped} ${plural(out.skipped, "decision or question", "decisions and questions")} left out of the backlog CSV: ${out.skipped === 1 ? "it isn't a work item" : "they aren't work items"}. Markdown or plain text keeps them.`);
    $("export-note-text").textContent = parts.join(" ");
    $("export-note-go").hidden = !out.notes;
    $("export-note").hidden = !parts.length;
    renderNext();
  }

  // The Next step buttons need at least one user story to send.
  function renderNext() {
    const n = N.counts(work.items).story;
    for (const b of document.querySelectorAll("#next-step .handoff-go")) b.disabled = !n;
    $("next-step-hint").textContent = n
      ? `Sends the ${n === 1 ? "user story" : `${n} user stories`}. Decisions, action items and questions stay here.`
      : "There are no user stories to send yet. Sort the notes, or change an item's type to User story.";
  }

  function fileName() {
    const base = (work.title.trim() || "meeting-notes").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return base.slice(0, 60) || "meeting-notes";
  }

  // The work has been changed by the user: an unedited sample becomes their
  // work, the note goes, a sample link leaves the address (it no longer
  // describes what's on screen, and it would win over the saved work on
  // reload) and the change is saved shortly.
  function changed() {
    adoptSample();
    hideNote();
    if (N.isSampleLink(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    renderExport();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // The first edit to a sample. Before the edited sample is saved over the
  // work saved in this browser, that work is copied to a backup and put on
  // the undo stack, and the status line says so.
  function adoptSample() {
    if (!sampleShowing) return;
    sampleShowing = false;
    if (!keepEarlier("using the example as your work")) return;
    adoptNote = ADOPTED;
    say("");
    // A message from the same click (such as "Deleted.") is shown with it.
    setTimeout(() => (adoptNote = ""), 0);
  }

  // Copies the saved work to the backup and onto the undo stack (once: the
  // sample picker may have put it there already). False when there's none.
  function keepEarlier(label) {
    const earlier = N.keepEarlierWork(storage);
    if (!earlier) return false;
    const top = undoStack[undoStack.length - 1];
    if (!top || !N.sameWork(JSON.parse(top.json), earlier)) addUndo(label, JSON.stringify(earlier));
    return true;
  }

  // A sample is on screen and not saved. The note says so, with a way back
  // to the saved work when there is some.
  function showSample() {
    sampleShowing = true;
    showNote(NOTE.example);
    $("state-note-back").hidden = !N.savedWork(storage);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    N.saveWork(storage, work);
  }

  function flushSave() {
    if (saveTimer) saveNow();
  }

  function hasWork() {
    return !N.isBlankWork(work);
  }

  // Called just before a change made with a button, so Undo can go back to
  // the work as it is now. A sample being changed becomes the user's work
  // first, so the earlier work sits below this step on the stack.
  function pushUndo(label) {
    adoptSample();
    addUndo(label, JSON.stringify(work));
  }

  function addUndo(label, json, sample) {
    undoStack.push({ label, json, sample: !!sample });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // Shows "Copied" on the button for a moment, as well as in the status line.
  const copyTimers = new Map();
  function copied(btn, message) {
    if (!copyTimers.has(btn)) btn.dataset.label = btn.textContent;
    clearTimeout(copyTimers.get(btn));
    btn.textContent = "Copied";
    copyTimers.set(btn, setTimeout(() => {
      btn.textContent = btn.dataset.label;
      copyTimers.delete(btn);
    }, COPIED_FOR));
    say(message);
  }

  function say(message, warn) {
    const text = [message, adoptNote].filter(Boolean).join(" ");
    const el = $("status");
    el.textContent = text;
    el.className = `status ${warn ? "status--warn" : "status--ok"}`;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      el.textContent = "";
      el.className = "status";
    }, adoptNote ? 10000 : 5000);
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function plural(n, one, many) {
    return n === 1 ? one : many || `${one}s`;
  }

  function joinList(items) {
    if (items.length <= 1) return items.join("");
    return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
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
  // Start. The note starts visible in the page, so showing it doesn't push the
  // tool down after the first paint. Hide it first; the lines below show it
  // again when there is something to say.
  hideNote();
  // Notes sent from another tool (#from=… in the address) are added after
  // the notes saved in this browser, or become the notes when there are
  // none. They're read once, so a reload doesn't add them again.
  const incoming = H ? H.receive("notes-to-stories") : null;
  const base = N.savedWork(storage) || N.blankWork();
  const merged = incoming && incoming.format === "notes" ? N.mergeNotes(base, incoming.text, incoming.data && incoming.data.title) : null;
  if (merged && merged.added) {
    const from = H.TOOL_NAMES[incoming.from] || "another tool";
    addUndo(`bringing in notes from ${from}`, JSON.stringify(base));
    load(merged.work);
    saveNow();
    say(`Brought in ${merged.added} ${plural(merged.added, "note line")} from ${from} and sorted ${merged.added === 1 ? "it" : "them"}. Undo takes ${merged.added === 1 ? "it" : "them"} out again.`);
  } else {
    const start = N.startingPoint(location.hash, storage, N.SAMPLES, DEFAULT_SAMPLE);
    load(start.work);
    if (start.from === "example" || start.from === "link") showSample();
    else if (start.from === "saved") showNote(NOTE.saved);
  }
})();
