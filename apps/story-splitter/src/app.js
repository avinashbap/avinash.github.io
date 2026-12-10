/*
 * The page: holds the story being split, reruns the splitting patterns after
 * every change, draws the proposed stories and fills in the export.
 * Everything on screen is built with DOM methods and textContent, never
 * innerHTML, because the story is typed or pasted text.
 *
 * Typing in the story fields redraws the proposals. Typing in a proposal
 * updates it in place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A sample, whether it's the first-visit example, picked from the list
 * or linked with #sample=<id>, is never saved by itself: the person's saved
 * work stays as it was until they change the sample. Then the saved work is
 * copied to a backup key first, and Undo brings it back.
 *
 * Projects (../shared/workspace.js): the work is saved in this page's
 * project, the project bar is shown, comments can be about the original
 * story or any smaller one, and a share link opens as a copy that behaves
 * like a sample until it's changed.
 */
(function () {
  "use strict";

  const S = window.Splitter;
  // Shared with the other tools (../shared/). A copy of this folder on its
  // own works without it: there are just no hand-off buttons.
  const H = window.AvinashHandoff || null;
  const W = window.AvinashWorkspace || null;
  const TOOL = "story-splitter";
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "online-checkout";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    sample: "This is an example, so you can see how it works. Your own work is still saved: Back to my work opens it again.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    unreadable: "The work saved here couldn't be read, so Story Splitter starts empty. It may be damaged, or from a newer version of this page.",
  };
  // Said when a sample, or a shared copy, becomes the person's work.
  const ADOPTED = "This example is now your work. Your earlier work is kept: Undo brings it back.";
  const ADOPTED_SHARED = "This shared copy is now your work. Your earlier work is kept: Undo brings it back.";
  // Each part of the story and the field it's typed in.
  const FIELDS = { title: "title", id: "story-id", story: "story", criteria: "criteria", notes: "notes" };

  let work = S.blankWork();
  let sampleShowing = false;   // an unchanged sample is on screen, and isn't saved
  let sharedShowing = false;   // that sample is a shared copy from a link
  let adoptedShared = false;   // the last sample made into the person's work was a shared copy
  let editStart = null;        // { json, sample } when focus entered a field, for undoing typed edits
  let saveTimer = null;
  let statusTimer = null;
  const storage = S.openStorage(window);
  const undoStack = [];
  const copyLabels = new Map(); // button → { label, timer } while it says "Copied"
  // The project bar: null when there's no workspace or storage is blocked.
  const bar = W ? W.register(TOOL, { items: () => S.commentItems(work), focusItem, isSample: () => sampleShowing, flush: flushSave }) : null;

  // ---------------------------------------------------------------------------
  // Toolbar: samples, start over, undo

  for (const s of S.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  if (!S.hasBacklog) $("format").querySelector('option[value="backlog"]').remove();
  $("next-step").hidden = !H;

  // A sample is named in the address (#sample=<id>) and isn't saved.
  $("sample").addEventListener("change", (e) => {
    const s = S.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    flushSave();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`);
    load(s.work);
    showSample(false);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to an empty story, saved at once, so a reload shows it and not the
  // example. Undo brings back what was there while the tab is open. Starting
  // over from a sample keeps the saved work, like any other change to it.
  function startOver() {
    const had = hasWork();
    const wasSample = sampleShowing;
    const kept = wasSample && adoptSample();
    if (!kept && had) pushUndo("starting over", null, wasSample);
    load(S.blankWork());
    sampleShowing = false;
    sharedShowing = false;
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(kept ? "Started over with an empty story. Your earlier work is kept: Undo brings it back."
      : `Started over with an empty story.${had ? " Undo brings back the old one." : ""}`);
    $("story").focus();
  }

  $("state-note-back").addEventListener("click", () => {
    const own = S.loadOwnWork(storage);
    if (!own) {
      hideNote();
      return;
    }
    pushUndo("going back to your work");
    load(own);
    sampleShowing = false;
    sharedShowing = false;
    hideNote();
    history.replaceState(null, "", location.pathname + location.search);
    say("Your own work is back. Undo shows the example again.", "ok");
    $("story").focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    editStart = null;
    if (last.sample) {
      // Back to an unchanged sample: shown, not saved, like any sample.
      flushSave();
      load(JSON.parse(last.json));
      showSample(Boolean(last.shared));
    } else {
      sampleShowing = false;
      load(JSON.parse(last.json));
      changed();
    }
    say(last.done || `Undid ${last.label}.`);
  });

  // Typing shouldn't add an undo step per key. The work as it was when a
  // field got focus becomes one step when the field's change is committed.
  // Field handlers below run first, because they sit deeper in the page.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isWorkField(e.target)) editStart = snapshot();
  });
  main.addEventListener("change", (e) => {
    if (!isWorkField(e.target) || editStart === null) return;
    const now = snapshot();
    if (now.json !== editStart.json) pushUndo("your last edit", editStart.json, editStart.sample, undefined, editStart.shared);
    editStart = now;
  });

  // ---------------------------------------------------------------------------
  // Story fields

  for (const [f, id] of Object.entries(FIELDS)) {
    $(id).addEventListener("input", (e) => {
      work.input[f] = e.target.value;
      renderSplits();
      changed();
    });
  }

  function renderParse(ctx) {
    const note = $("story-parse");
    if (!S.clean(work.input.story)) {
      note.textContent = "";
      return;
    }
    if (ctx.parsed.ok) {
      note.className = "parse-note parse-note--ok";
      note.textContent = `Read as: who is “${ctx.parsed.role}”, wants “${ctx.parsed.want}”${ctx.parsed.soThat ? `, so that “${ctx.parsed.soThat}”` : ", with no “so that”"}.`;
    } else {
      note.className = "parse-note";
      note.textContent = "This doesn't follow As a … I want … so that …, so the smaller stories will say “user”. Splits are still suggested.";
    }
  }

  // ---------------------------------------------------------------------------
  // Proposed stories

  function renderSplits() {
    const r = S.resolve(work);
    renderParse(r.ctx);
    $("patterns").replaceChildren(...S.ORDER.filter((p) => p !== "custom").map((p) => {
      const on = r.found.includes(p);
      return h("li", { class: `pattern-chip${on ? " pattern-chip--on" : ""}`, title: S.PATTERNS[p].hint },
        `${on ? "✓ " : ""}${S.PATTERNS[p].name}${on ? "" : " (not found)"}`);
    }));
    const list = $("splits");
    if (!r.items.length) {
      list.replaceChildren(h("li", { class: "empty" }, S.clean(work.input.story)
        ? "No split found. The story may already be small enough: check it fits in a few days of work. You can still add your own stories."
        : "Write or paste a story above to see ways to split it."));
    } else {
      list.replaceChildren(...r.items.map((x, i) => card(x, i)));
    }
    renderStatus(r);
    renderPrint(r);
    renderExport();
  }

  function card(x, i) {
    const n = i + 1;
    const taId = `split-${n}`;
    const area = h("textarea", { id: taId, rows: "3", spellcheck: "true", "data-id": x.id });
    area.value = x.text;
    const warn = h("p", { class: "split__warn", id: `warn-${n}` });
    paintWarn(warn, x.warning);
    area.setAttribute("aria-describedby", `why-${n} warn-${n}`);

    const keep = h("input", { type: "checkbox", id: `keep-${n}` });
    keep.checked = x.keep;
    keep.addEventListener("change", () => {
      work = S.setKeep(work, x.id, keep.checked);
      li.classList.toggle("split--dropped", !keep.checked);
      const adopted = afterCardChange();
      say(adopted ? adoptedText() : keep.checked ? `Kept story ${n}.` : `Dropped story ${n}. It stays here, crossed out, in case you want it back.`);
    });

    const tools = h("div", { class: "split__tools" },
      h("label", { class: "choice", for: `keep-${n}` }, keep, "Keep this story"));
    if (x.custom) {
      tools.append(h("button", { type: "button", class: "delete", "aria-label": `Remove story ${n}` }, "Remove"));
      tools.lastChild.addEventListener("click", () => {
        const adopted = record(`removing story ${n}`);
        work = S.removeCustom(work, x.id);
        renderSplits();
        say(adopted ? adoptedText() : `Removed story ${n}. Undo brings it back.`);
        $("add-story").focus();
      });
    } else {
      const reset = h("button", { type: "button", "aria-label": `Undo my edits to story ${n}` }, "Undo my edits");
      reset.hidden = !x.edited;
      reset.addEventListener("click", () => {
        const adopted = record(`going back to the suggestion for story ${n}`);
        work = S.resetEdit(work, x.id);
        area.value = x.suggested;
        reset.hidden = true;
        paintWarn(warn, S.valueWarning(x.suggested));
        afterCardChange();
        area.focus();
        say(adopted ? adoptedText() : `Story ${n} is back to the suggestion. Undo brings your edit back.`);
      });
      tools.append(reset);
      area.addEventListener("input", () => {
        reset.hidden = area.value === x.suggested;
      });
    }

    // Write criteria: this kept story goes to Acceptance Criteria Generator.
    let send = null;
    if (H) {
      send = h("button", { type: "button", class: "handoff-card", "aria-label": `Write criteria for story ${n} in Acceptance Criteria Generator` },
        "Write criteria ", h("span", { "aria-hidden": "true" }, "→"));
      send.hidden = !x.keep;
      send.disabled = !S.clean(x.text);
      send.addEventListener("click", () => {
        const payload = S.criteriaPayload(work, x.id);
        if (!payload) return;
        flushSave();
        if (!H.send(payload)) say("Acceptance Criteria Generator couldn't be opened from here: this browser is blocking the storage a hand-off needs. Copy the story instead.", "warn");
      });
      keep.addEventListener("change", () => {
        send.hidden = !keep.checked;
      });
      tools.append(send);
    }

    area.addEventListener("input", () => {
      work = S.editText(work, x.id, area.value);
      paintWarn(warn, S.valueWarning(area.value));
      if (send) send.disabled = !S.clean(area.value);
      afterCardChange();
    });

    const li = h("li", { class: `split${x.keep ? "" : " split--dropped"}` },
      h("p", { class: "split__head" },
        h("label", { class: "split__no", for: taId }, `Story ${n}`),
        h("span", { class: "split__pattern" }, S.PATTERNS[x.pattern].name)),
      h("p", { class: "split__why", id: `why-${n}` }, x.why),
      area, warn, tools);
    return li;
  }

  function paintWarn(el, text) {
    el.textContent = text ? `Warning: ${text}` : "";
    el.hidden = !text;
  }

  // A change inside a card: no redraw, so focus stays put. Returns true when
  // the change turned a sample into the person's work.
  function afterCardChange() {
    const r = S.resolve(work);
    renderStatus(r);
    renderPrint(r);
    renderExport();
    return changed();
  }

  function renderStatus(r) {
    const status = $("split-status");
    status.textContent = S.summaryLine(r);
    const warn = r.items.some((x) => x.keep && x.warning);
    status.className = `check-status${r.items.length ? (warn ? " check-status--warn" : " check-status--ok") : ""}`;
    status.hidden = !r.items.length;
    renderChecks(r);
  }

  // Each kept story with a warning gets a button that takes you to its text.
  function renderChecks(r) {
    const list = $("split-checks");
    const items = [];
    r.items.forEach((x, i) => {
      if (!x.keep || !x.warning) return;
      const n = i + 1;
      const go = h("button", { type: "button" }, `Go to story ${n}`);
      go.addEventListener("click", () => goTo(`split-${n}`));
      items.push(h("li", null, go, h("span", null, x.warning)));
    });
    list.replaceChildren(...items);
    list.hidden = !items.length;
  }

  // A comment's Go to: the original story's text, or a smaller story's.
  function focusItem(itemId) {
    const at = S.itemPosition(work, itemId);
    if (at === 0) goTo("story");
    else if (at > 0) goTo(`split-${at}`);
  }

  function goTo(id) {
    const el = $(id);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function renderPrint(r) {
    $("print-list").replaceChildren(...r.items.filter((x) => x.keep).map((x) => h("li", null, S.clean(x.text))));
  }

  $("add-story").addEventListener("click", () => {
    if (work.custom.length >= S.MAX_CUSTOM) return say(`You can add up to ${S.MAX_CUSTOM} stories of your own.`, "warn");
    const adopted = record("adding a story");
    const role = S.parseStory(work.input.story).role || "user";
    work = S.addCustom(work, `As ${S.article(role)} ${role}, I want `);
    renderSplits();
    if (adopted) say(adoptedText());
    const areas = document.querySelectorAll("#splits textarea");
    const last = areas[areas.length - 1];
    if (last) {
      last.focus();
      last.setSelectionRange(last.value.length, last.value.length);
    }
  });

  // ---------------------------------------------------------------------------
  // Export

  function renderExport() {
    const f = $("format").value;
    $("export").value = f === "csv" ? S.toCSV(work) : f === "backlog" ? S.toBacklogCSV(work, work.backlog) : S.toMarkdown(work);
    $("backlog-for").hidden = f !== "backlog";
    renderNext();
  }

  // The Next step button needs at least one kept story to send.
  function renderNext() {
    const payload = S.storyMapPayload(work);
    $("send-story-map").disabled = !payload;
    $("next-step-hint").textContent = payload
      ? `Sends ${payload.label.replace(/ from .*$/, "")}: the original story becomes the activity and each pattern a step.`
      : "There are no kept stories to send yet. Write a story above, or keep one of the suggestions.";
  }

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

  $("send-story-map").addEventListener("click", () => {
    const payload = S.storyMapPayload(work);
    if (!payload) return;
    flushSave();
    if (!H.send(payload)) say("User Story Map couldn't be opened from here: this browser is blocking the storage a hand-off needs. Download the CSV instead.", "warn");
  });

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flashCopied(btn);
      say("Copied.", "ok");
    });
  });

  // HTML for Word, Outlook, Confluence, Jira and Teams, with tab-separated
  // text beside it, so a paste into Excel fills columns.
  $("copy-formatted").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const plain = S.toTSV(work);
    const plainOnly = () => copyText(plain, () => {
      flashCopied(btn);
      say("Copied as plain text; your browser can't copy formatting.");
    });
    if (!(navigator.clipboard && navigator.clipboard.write && typeof window.ClipboardItem === "function")) return plainOnly();
    let item;
    try {
      item = new window.ClipboardItem({
        "text/html": new Blob([S.toHTML(work)], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      });
    } catch (err) {
      return plainOnly();
    }
    navigator.clipboard.write([item]).then(() => {
      flashCopied(btn);
      say("Copied the kept stories as a table. Paste into Word, Outlook, Confluence, Jira or Teams, or into Excel for columns.", "ok");
    }, plainOnly);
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

  // The button itself says "Copied" for two seconds.
  function flashCopied(btn) {
    const state = copyLabels.get(btn) || { label: btn.textContent, timer: null };
    clearTimeout(state.timer);
    btn.textContent = "Copied";
    state.timer = setTimeout(() => {
      btn.textContent = state.label;
      copyLabels.delete(btn);
    }, 2000);
    copyLabels.set(btn, state);
  }

  // A CSV starts with a byte order mark, so Excel reads it as UTF-8.
  $("download").addEventListener("click", () => {
    const f = $("format").value;
    const csv = f === "csv" || f === "backlog";
    const text = $("export").value;
    const blob = csv ? new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }) : new Blob([text], { type: "text/markdown;charset=utf-8" });
    const base = slug(work.input.title) || "story-split";
    const a = h("a", { href: URL.createObjectURL(blob), download: `${f === "backlog" ? `${base}-${work.backlog}` : base}.${csv ? "csv" : "md"}` });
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
    work = S.normalize(next);
    for (const [f, id] of Object.entries(FIELDS)) $(id).value = work.input[f];
    $("backlog-target").value = work.backlog;
    renderSplits();
  }

  // The work has been changed by the person: hide the note, drop a sample
  // link from the address (it would win over the saved work on reload) and
  // save shortly. The first change to a sample makes it their work. Returns
  // true when that change kept earlier saved work.
  function changed() {
    const adopted = sampleShowing && adoptSample();
    if (adopted) say(adoptedText());
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
    return adopted;
  }

  // Called just before a change made with a button, so Undo can go back to
  // the work as it is now. When the change turns a sample into the person's
  // work, Undo brings back their earlier work instead. Returns true then.
  function record(label) {
    const wasSample = sampleShowing;
    const wasShared = sharedShowing;
    if (wasSample && adoptSample()) {
      changed();
      return true;
    }
    pushUndo(label, null, wasSample, undefined, wasShared);
    changed();
    return false;
  }

  // The sample on screen becomes the person's work. Saved work with anything
  // in it is copied to the backup key first and becomes an undo step.
  // Returns true when there was saved work to keep.
  function adoptSample() {
    adoptedShared = sharedShowing;
    sampleShowing = false;
    sharedShowing = false;
    const own = S.backupWork(storage);
    if (!own) return false;
    pushUndo("your earlier work", JSON.stringify(own), false, "Your earlier work is back.");
    editStart = null;
    return true;
  }

  function adoptedText() {
    return adoptedShared ? ADOPTED_SHARED : ADOPTED;
  }

  // Saved, and the project list told what's in it.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (S.saveWork(storage, work) && W) W.saved(TOOL, S.summary(work));
  }

  // Saves a change that's still waiting, and nothing otherwise, so an
  // unchanged sample is never saved.
  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

  // An unchanged sample, or a shared copy from a link, is on screen.
  function showSample(shared) {
    sampleShowing = true;
    sharedShowing = Boolean(shared);
    const own = S.loadOwnWork(storage);
    showNote(shared ? NOTE.shared : own ? NOTE.sample : NOTE.example, Boolean(own));
  }

  function showNote(text, back) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = !back;
    $("state-note").hidden = false;
    if (bar) bar.refresh();
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function snapshot() {
    return { json: JSON.stringify(work), sample: sampleShowing, shared: sharedShowing };
  }

  // shared: the step is a shared copy from a link, so Undo shows its note.
  function pushUndo(label, json, sample, done, shared) {
    const isSample = sample === undefined ? sampleShowing : Boolean(sample);
    const step = { label, json: json || JSON.stringify(work), sample: isSample, shared: isSample && Boolean(shared === undefined ? sharedShowing : shared), done };
    const top = undoStack[undoStack.length - 1];
    if (top && top.json === step.json && top.sample === step.sample) return;
    undoStack.push(step);
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  function hasWork() {
    return !S.isBlankWork(work);
  }

  // Fields that edit the work. The sample picker and the export controls
  // change it in other ways, or not at all.
  function isWorkField(el) {
    return el.matches("input, textarea") && !el.closest(".top-tools, .export-tools, #export");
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
  // What opens: a share link (#share=…), then a story sent from another tool
  // (#from=…), then a sample link, then saved work, then the example.
  start();

  async function start() {
    // A share link shows the shared work as a copy, like a sample: it's saved
    // only once it's changed. The project bar offers to save it as a new
    // project. A damaged link leaves the bar's message and opens as usual.
    if (W && W.hasShare()) {
      const shared = await W.receiveShare(TOOL);
      const sharedWork = shared ? S.sharedWork(shared.data) : null;
      if (sharedWork) {
        load(sharedWork);
        showSample(true);
        return;
      }
      if (shared) say("That link doesn't hold a story this page can open.", "warn");
    }
    // A story sent from another tool takes the place of the story here.
    // Saved work with anything in it is copied to the backup key first, and
    // Undo brings it back. It's read once, so a reload doesn't bring it in again.
    // Damaged saved work is noted first: reading it removes it.
    const unreadable = S.isUnreadable(storage);
    const incoming = H ? H.receive("story-splitter") : null;
    const story = incoming && incoming.format === "story" ? incoming : null;
    const saved = story ? S.loadWork(storage) || S.blankWork() : null;
    const received = story ? S.workFromStory(story.text, story.data, saved.backlog) : null;
    if (received) {
      const from = H.TOOL_NAMES[incoming.from] || "another tool";
      const own = S.backupWork(storage);
      pushUndo(`bringing in a story from ${from}`, JSON.stringify(own || saved), false, own ? "Your earlier work is back." : "The story you brought in is out again.");
      load(received);
      saveNow();
      say(`Brought in a story from ${from}. ${own ? "Undo brings back what you had." : "Undo takes it out again."}`, "ok");
      if (unreadable) showNote(NOTE.unreadable, false);
    } else {
      let begin = S.startingPoint(location.hash, storage, S.SAMPLES, DEFAULT_SAMPLE);
      if (unreadable && begin.from === "example") begin = { from: "unreadable", work: S.blankWork(), sampleId: null };
      load(begin.work);
      if (begin.from === "example" || begin.from === "link") showSample(false);
      else if (begin.from === "saved") showNote(NOTE.saved, false);
      else if (begin.from === "unreadable") showNote(NOTE.unreadable, false);
    }
    if (bar) bar.refresh();
  }
})();
