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
 * A first visit opens a sample as a worked example.
 */
(function () {
  "use strict";

  const N = window.NotesToStories;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "returns-workshop";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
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
  const storage = N.openStorage(window);
  const undoStack = [];

  for (const s of N.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = N.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`);
    hideNote();
    load(N.workFromSample(s));
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back your work." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    const had = hasWork();
    if (had) pushUndo("starting over");
    load(N.blankWork());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over with empty notes.${had ? " Undo brings back the old ones." : ""}`);
    $("notes").focus();
  }

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    load(JSON.parse(last.json), true);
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
  $("copy").addEventListener("click", async () => {
    const text = $("export").value;
    try {
      await navigator.clipboard.writeText(text);
      say("Copied.");
    } catch (e) {
      $("export").select();
      say("Your browser blocked copying. The text is selected: press Ctrl+C or Cmd+C.", true);
    }
  });
  $("download").addEventListener("click", () => {
    const f = $("format").value;
    const ext = { md: "md", csv: "csv", txt: "txt" }[f];
    const type = { md: "text/markdown", csv: "text/csv", txt: "text/plain" }[f];
    const blob = new Blob([f === "csv" ? "﻿" + $("export").value : $("export").value], { type: `${type};charset=utf-8` });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${fileName()}.${ext}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(`Downloaded ${fileName()}.${ext}.`);
  });

  window.addEventListener("pagehide", flushSave);

  // ---------------------------------------------------------------------------

  function roles() {
    const r = N.parseRoles(work.roles);
    return r.length ? r : N.DEFAULT_ROLES;
  }

  function withId(item) {
    item.id = `i${nextId++}`;
    return item;
  }

  function load(w, keepUndo) {
    work = N.normalizeWork(w);
    nextId = 1;
    for (const it of work.items) withId(it);
    $("title").value = work.title;
    $("notes").value = work.notes;
    $("roles").value = work.roles;
    if (!keepUndo) {
      undoStack.length = 0;
      $("undo").disabled = true;
    }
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

  function showMissing(item, el) {
    const miss = N.missingParts(item);
    el.textContent = miss.length ? `Still to fill in: ${joinList(miss)}.` : "";
    el.hidden = !miss.length;
  }

  function focusField(id, key) {
    const el = $(`${id}-${key}`);
    if (el) el.focus();
  }

  function renderCounts() {
    const c = N.counts(work.items);
    const gaps = work.items.filter((i) => N.missingParts(i).length).length;
    $("counts").textContent = work.items.length
      ? `${c.story} ${plural(c.story, "story", "stories")}, ${c.decision} ${plural(c.decision, "decision")}, ${c.action} ${plural(c.action, "action item")}, ${c.question} ${plural(c.question, "open question")}. ${gaps ? `${gaps} still ${gaps === 1 ? "has" : "have"} a [placeholder] to fill in.` : "Nothing left to fill in."}`
      : "";
  }

  function renderExport() {
    const f = $("format").value;
    const title = work.title.trim() || "Meeting notes";
    $("export").value = f === "csv" ? N.toCSV(work.items) : f === "txt" ? N.toPlainText(work.items, title) : N.toMarkdown(work.items, title);
  }

  function fileName() {
    const base = (work.title.trim() || "meeting-notes").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return base.slice(0, 60) || "meeting-notes";
  }

  function changed() {
    renderExport();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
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

  function pushUndo(label) {
    undoStack.push({ label, json: JSON.stringify(work) });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  function say(text, warn) {
    const el = $("status");
    el.textContent = text;
    el.className = `status ${warn ? "status--warn" : "status--ok"}`;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      el.textContent = "";
      el.className = "status";
    }, 5000);
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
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
  const start = N.startingPoint(location.hash, storage, N.SAMPLES, DEFAULT_SAMPLE);
  load(start.work);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
