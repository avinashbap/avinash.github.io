/*
 * The page: reads the pasted stories, runs the checks and shows an overview
 * and one card per story. All output is built with DOM methods and
 * textContent, never innerHTML, because pasted text is untrusted.
 *
 * Undo: anything that replaces the stories (Start over, a sample, opening a
 * file, Back to my work) first keeps the text as it was, and the Undo button
 * brings it back. Typing is left to the browser's own undo (Ctrl+Z).
 *
 * Samples are never saved by themselves. The first change to a sample makes
 * it your work: the stories saved before are kept under a backup key and on
 * the Undo list, then the change is saved.
 *
 * Projects (../shared/workspace.js): the stories are saved in this page's
 * project, the project bar is shown, and a share link opens as a copy that
 * behaves like a sample until it's changed. A story's issue key, such as
 * S-1 from Notes to Stories, is shown with its title and sent on with it.
 */
(function () {
  "use strict";

  const S = window.StoryChecker;
  // Shared with the other tools (../shared/). A copy of this folder on its
  // own works without them: there's just no import panel or hand-off.
  const H = window.AvinashHandoff || null;
  const Imp = window.AvinashImport || null;
  const W = window.AvinashWorkspace || null;
  const TOOL = "story-checker";
  // sampleOn while a shared copy from a link is on screen.
  const SHARED = "#shared";
  const $ = (id) => document.getElementById(id);
  const input = $("stories");
  const status = $("status");
  const output = $("output");
  const note = $("state-note");
  // Your stories are kept in this browser only. null when storage is blocked.
  const store = S.storageOf(window);
  // Drawing hundreds of cards gets slow. The report always covers every story.
  const CARD_LIMIT = 200;

  const SEVERITIES = [
    { key: "problem", heading: "Problems", icon: "✕" },
    { key: "look", heading: "Worth a look", icon: "?" },
    { key: "good", heading: "Good", icon: "✓" },
  ];
  const VERDICT_ICONS = { ready: "✓", work: "!", rework: "✕" };
  // The legend names each underline style in words, so it works without color.
  const MARK_KINDS = [
    { kind: "vague", sample: "dashed underline", meaning: "vague or hard to test" },
    { kind: "split", sample: "double underline", meaning: "may join two goals" },
    { kind: "design", sample: "dotted underline", meaning: "describes a design" },
    { kind: "dependency", sample: "wavy underline", meaning: "depends on other work" },
  ];

  let checked = null;
  let checkedText = null;  // the text `checked` was made from
  let timer = null;
  let sayTimer = null;
  let tellTimer = null;
  let saveTimer = null;
  // The id of the sample on screen while it's unchanged and unsaved, or null.
  let sampleOn = null;
  // Each step is { label, text, sample }: the stories before a change, and
  // the sample id when they were an unsaved sample.
  const undoStack = [];
  const flashTimers = new Map();
  // The project bar: null when there's no workspace or storage is blocked.
  const bar = W ? W.register(TOOL, {
    items: () => (checked ? S.commentItems(checked.stories.map((r) => r.story)) : []),
    focusItem: (id) => {
      const story = checked && S.storyForItem(checked.stories.map((r) => r.story), id);
      if (!story) return;
      const card = $(`story-${story.number}`);
      if (card) card.scrollIntoView({ block: "start" });
      showStory(story.number);
    },
    isSample: () => sampleOn !== null,
    flush: flushSave,
  }) : null;

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of S.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(update, 250);
    changed();
  });

  // A sample isn't saved, so the stories saved in this browser stay as they
  // were until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = S.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    const kept = keep(`loading the ${s.label.split(":")[0].toLowerCase()} sample`, s.text);
    showSample(s);
    tell(`Loaded the sample "${s.label}". It's made up.${kept ? " Undo brings back what you had." : ""}`);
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

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToMyWork);
  $("undo").addEventListener("click", undo);

  // A change made less than 400 ms before leaving the page is saved too.
  window.addEventListener("pagehide", () => {
    if (saveTimer) saveNow();
  });

  $("copy").addEventListener("click", (e) => copyReport(e.currentTarget));
  $("copy-formatted").addEventListener("click", (e) => copyFormatted(e.currentTarget));
  $("download").addEventListener("click", downloadReport);

  // Rows from a spreadsheet, Jira or Azure DevOps become stories in the box.
  // Add puts them after your stories and removes nothing; Replace puts them
  // in place of your stories. Both can be undone. An example on screen isn't
  // your work: the rows go with the stories saved in this browser, if any.
  if (Imp) {
    Imp.panel($("import-box"), {
      idPrefix: "sc-imp",
      fields: S.IMPORT_FIELDS,
      hint: "Put column names in the first row. It looks for Summary or Title, Issue key or ID, Description and Acceptance criteria, the names Jira and Azure DevOps use in a CSV export. The story sentence comes from the Description when it says \"As a …\", otherwise from the Summary. Each line of Acceptance criteria becomes a criterion.",
      onImport({ records, mode }) {
        clearTimeout(timer);
        const replace = mode === "replace";
        const wasSample = sampleOn;
        const own = wasSample ? S.savedText(store) : input.value;
        const result = S.importStories(replace ? "" : own, records, replace ? "replace" : "add");
        if (!result.added) return false;
        if (wasSample && own.trim()) {
          // Your saved stories are about to be saved over: keep a copy.
          S.backupWork(store, own);
          pushUndo(replace ? "replacing your stories" : "adding the rows", own, null);
        } else {
          pushUndo(replace ? "replacing your stories" : "adding the rows", input.value, wasSample);
        }
        input.value = result.text;
        sampleOn = null;
        update();
        hideNote();
        setAddress("");
        saveNow();
        const n = count(result.added, "story", "stories");
        if (replace && own.trim()) return `Replaced your stories with ${n}. Undo brings back what you had.`;
        if (wasSample && !own.trim()) return `Brought in ${n} in place of the example. Undo brings the example back.`;
        return `Added ${n}. Undo takes ${result.added === 1 ? "it" : "them"} out again.`;
      },
    });
  } else {
    $("import-details").hidden = true;
  }

  // ---------------------------------------------------------------------------

  function readFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result);
      clearTimeout(timer);
      const replaced = keep(`opening ${file.name}`, text);
      input.value = text;
      update();
      hideNote();
      setAddress("");
      const earlier = sampleOn ? adopt(`opening ${file.name}`) : false;
      saveNow();
      tell(`Opened ${file.name}.${earlier ? " Your earlier work is kept: Undo brings it back." : replaced ? " Undo brings back what you had." : ""}`);
    };
    reader.onerror = () => {
      status.className = "status status--warn";
      status.textContent = "That file couldn't be read.";
    };
    reader.readAsText(file);
  }

  function update() {
    checked = S.checkText(input.value);
    checkedText = input.value;
    const sum = checked.summary;
    if (!sum.stories) {
      output.hidden = true;
      status.className = "status";
      status.textContent = "";
      return;
    }
    status.className = "status status--summary";
    status.textContent = S.summaryLine(sum);
    output.hidden = false;
    $("report-status").textContent = "";
    renderOverview();
    renderCards();
  }

  // ---------------------------------------------------------------------------
  // Saving, the note above the input, and Start over

  // Something the user typed changed the stories: hide the note, drop a
  // sample link from the address (a reload would bring the sample back over
  // your work) and save shortly after the last change. The untouched example
  // is never saved.
  function changed() {
    hideNote();
    setAddress("");
    const wasShared = sampleOn === SHARED;
    if (sampleOn && adopt("editing the example")) {
      tell(`This ${wasShared ? "shared copy" : "example"} is now your work. Your earlier work is kept: Undo brings it back.`);
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }

  // Saved, and the project list told what's in it.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (S.saveWork(store, input.value) && W) {
      const sum = checked && checkedText === input.value ? checked.summary : S.checkText(input.value).summary;
      W.saved(TOOL, { title: "", summary: S.summaryText(sum) });
    }
  }

  // Saves a change that's still waiting, and nothing otherwise, so an
  // untouched sample is never saved.
  function flushSave() {
    if (saveTimer) saveNow();
  }

  // The sample on screen is about to be saved as your work. Stories saved
  // before are copied to the backup key and put on the Undo list first.
  // Returns true when there were earlier stories to keep.
  function adopt(label) {
    sampleOn = null;
    const earlier = S.savedText(store);
    if (!earlier || earlier === input.value) return false;
    S.backupWork(store, earlier);
    const top = undoStack[undoStack.length - 1];
    if (!top || top.sample || top.text !== earlier) pushUndo(label, earlier, null);
    return true;
  }

  function showSample(s) {
    clearTimeout(timer);
    input.value = s.text;
    sampleOn = s.id;
    setAddress(`#sample=${s.id}`);
    update();
    showNote("example");
  }

  function showNote(kind) {
    if (!kind) return hideNote();
    $("state-note-text").textContent = S.NOTES[kind];
    // While a sample shows, offer the way back to stories saved before.
    $("state-note-back").hidden = !((kind === "example" || kind === "shared") && sampleOn && S.savedText(store));
    note.hidden = false;
    if (bar) bar.refresh();
  }

  function hideNote() {
    note.hidden = true;
  }

  // Back to the empty tool. The empty state is saved straight away, so a
  // reload shows the empty tool rather than the example again. Undo brings
  // the stories back while the page is open.
  function startOver() {
    clearTimeout(timer);
    const wasSample = sampleOn;
    const replaced = keep("starting over", "");
    input.value = "";
    setAddress("");
    update();
    hideNote();
    const earlier = wasSample ? adopt("starting over") : false;
    saveNow();
    tell(earlier ? "Started over. Your earlier work is kept: Undo brings it back."
      : replaced ? `Started over. Undo brings back ${wasSample ? "the example" : "your stories"}.` : "Started over.");
    input.focus();
  }

  // Leaves the sample for the stories saved in this browser.
  function backToMyWork() {
    const saved = S.savedText(store);
    if (!saved) return;
    clearTimeout(timer);
    keep("going back to your work", saved);
    input.value = saved;
    sampleOn = null;
    setAddress("");
    update();
    hideNote();
    tell("Back to your work. Undo shows the example again.");
    input.focus();
  }

  // ---------------------------------------------------------------------------
  // Undo

  // Keeps the stories on screen before they're replaced with `next`.
  // Returns true when there was something to keep.
  function keep(label, next) {
    const text = input.value;
    if (!text.trim() || text === next) return false;
    pushUndo(label, text, sampleOn);
    return true;
  }

  function pushUndo(label, text, sample) {
    undoStack.push({ label, text, sample: sample || null });
    if (undoStack.length > 50) undoStack.shift();
    $("undo").disabled = false;
  }

  function undo() {
    const last = undoStack.pop();
    if (!last) return;
    clearTimeout(timer);
    if (last.sample) {
      // Back to an unsaved sample: what's on screen now is saved first.
      flushSave();
      const s = S.SAMPLES.find((x) => x.id === last.sample);
      input.value = last.text;
      sampleOn = last.sample;
      setAddress(s ? `#sample=${s.id}` : "");
      update();
      showNote(last.sample === SHARED ? "shared" : "example");
    } else {
      input.value = last.text;
      sampleOn = null;
      setAddress("");
      update();
      hideNote();
      saveNow();
    }
    const button = $("undo");
    button.disabled = !undoStack.length;
    if (button.disabled && document.activeElement === button) input.focus();
    tell(`Undid ${last.label}.`);
  }

  // Messages about Undo and samples, shown next to the toolbar.
  function tell(message) {
    const box = $("tool-status");
    box.textContent = message;
    clearTimeout(tellTimer);
    tellTimer = setTimeout(() => (box.textContent = ""), 10000);
  }

  // Changing the address can fail on some pages opened from file://. The
  // tool works the same without it. An empty hash clears a sample link and
  // leaves other things after the # alone.
  function setAddress(hash) {
    if (!hash && !/^#sample=/.test(location.hash)) return;
    try {
      history.replaceState(null, "", hash || location.pathname + location.search);
    } catch (e) {
      // Leave the address as it is.
    }
  }

  // ---------------------------------------------------------------------------
  // Overview table

  function renderOverview() {
    const shown = checked.stories.slice(0, CARD_LIMIT);
    const rows = shown.map((r) => {
      const go = h("button", { type: "button", class: "link" }, `${r.story.number}. ${S.keyedTitle(r.story)}`);
      go.addEventListener("click", () => showStory(r.story.number));
      return h("tr", null,
        h("td", null, go),
        h("td", null, verdict(r.verdict)),
        h("td", { class: "num" }, String(r.counts.problem)),
        h("td", { class: "num" }, String(r.counts.look)));
    });
    $("overview").replaceChildren(h("table", null,
      h("caption", null, "Overview"),
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, "Story"),
        h("th", { scope: "col" }, "Verdict"),
        h("th", { scope: "col", class: "num" }, "Problems"),
        h("th", { scope: "col", class: "num" }, "Worth a look"))),
      h("tbody", null, ...rows)));
  }

  function showStory(number) {
    const title = $(`story-${number}-title`);
    if (title) title.focus();
  }

  // ---------------------------------------------------------------------------
  // Story cards

  function renderCards() {
    const cards = $("cards");
    const total = checked.stories.length;
    cards.replaceChildren(...checked.stories.slice(0, CARD_LIMIT).map((r) => card(r, total)));
    if (total > CARD_LIMIT) {
      cards.append(h("p", { class: "empty" }, `Showing the first ${CARD_LIMIT} of ${total} stories. The report covers all of them.`));
    }
  }

  function card(r, total) {
    const s = r.story;
    const id = `story-${s.number}`;
    return h("article", { class: "card story", id, "aria-labelledby": `${id}-title` },
      h("div", { class: "story__head" },
        h("div", null,
          h("p", { class: "card__kicker" }, `Story ${s.number} of ${total} · line ${s.line}`),
          h("h3", { class: "card__title", id: `${id}-title`, tabindex: "-1" }, S.keyedTitle(s))),
        verdict(r.verdict, "verdict--big")),
      h("div", { class: "story__body" }, storyText(r), findings(r)),
      invest(r),
      nextSteps(r));
  }

  // "Split this story" and "Write criteria" send the story, with its
  // criteria, to Story Splitter or Acceptance Criteria Generator in this
  // browser. The one that fits the findings is listed first, in bold.
  const NEXT = [
    { to: "story-splitter", text: "Split this story", fits: ["two-goals", "long-story", "many-criteria"] },
    { to: "acceptance-criteria-generator", text: "Write criteria", fits: ["no-criteria", "gwt-no-then", "no-result", "no-unhappy"] },
  ];

  function nextSteps(r) {
    if (!H) return "";
    const s = r.story;
    const id = `story-${s.number}`;
    const found = new Set(r.findings.map((f) => f.id));
    const empty = !s.narrative.text;
    const status = h("p", { class: "story__next-status", id: `${id}-next-status`, role: "status" });
    const buttons = NEXT
      .map((n) => Object.assign({ suggested: n.fits.some((f) => found.has(f)) }, n))
      .sort((a, b) => Number(b.suggested) - Number(a.suggested))
      .map((n) => {
        const b = h("button", {
          type: "button",
          class: `handoff-card${n.suggested ? " handoff-card--suggested" : ""}`,
          "aria-describedby": `${id}-title${empty ? ` ${id}-next-hint` : ""}`,
        }, `${n.text} `, h("span", { "aria-hidden": "true" }, "→"));
        b.disabled = empty;
        b.addEventListener("click", () => sendStory(s, n.to, status));
        return b;
      });
    return h("div", { class: "story__next" },
      h("p", { class: "story__next-label" }, "Next step for this story:"),
      ...buttons,
      empty ? h("p", { class: "story__next-hint", id: `${id}-next-hint` }, "There's no story sentence to send yet.") : "",
      status);
  }

  function sendStory(story, to, status) {
    // Your latest typing is saved first, so it's here when you come back.
    if (saveTimer) saveNow();
    if (!H.send(S.storyPayload(story, to))) {
      status.textContent = `${H.TOOL_NAMES[to] || "That tool"} couldn't be opened from here: this browser is blocking the storage a hand-off needs. Copy the story instead.`;
    }
  }

  function storyText(r) {
    const s = r.story;
    const n = s.narrative;
    const box = h("div", { class: "story__text" }, h("h4", null, "The story"));
    box.append(n.text
      ? h("p", { class: "narrative" }, ...highlighted(n.text, r.marks.narrative))
      : h("p", { class: "empty" }, "No story sentence found."));
    box.append(h("dl", { class: "shape" }, ...part("Who", n.role), ...part("Wants", n.goal), ...part("So that", n.benefit)));

    box.append(h("h4", null, "Acceptance criteria"));
    box.append(s.criteria.length
      ? h("ol", { class: "criteria" }, ...s.criteria.map((c, i) => criterion(c, r.marks.criteria[i])))
      : h("p", { class: "empty" }, "None found."));

    if (s.notes.length) {
      box.append(h("h4", null, "Notes"));
      box.append(h("ul", { class: "notes" }, ...s.notes.map((note, i) =>
        h("li", null, note.heading ? h("strong", null, `${note.heading}: `) : "", ...highlighted(note.text, r.marks.notes[i])))));
    }

    const kinds = new Set([r.marks.narrative, ...r.marks.criteria.flat(), ...r.marks.notes].flat().map((m) => m.kind));
    if (kinds.size) {
      box.append(h("ul", { class: "legend", "aria-label": "Key to the marked words" },
        ...MARK_KINDS.filter((k) => kinds.has(k.kind)).map((k) =>
          h("li", null, h("mark", { class: `hl hl--${k.kind}` }, k.sample), ` ${k.meaning}`))));
    }
    return box;
  }

  function part(label, span) {
    return [
      h("dt", null, label),
      span ? h("dd", null, span.text) : h("dd", { class: "missing" }, h("span", { "aria-hidden": "true" }, "✕ "), "Missing"),
    ];
  }

  function criterion(c, marks) {
    if (c.style === "plain") return h("li", null, ...highlighted(c.lines[0].text, marks[0]));
    // Given/When/Then: one line per step, with the keyword in bold.
    return h("li", { class: "gwt" }, ...c.lines.map((line, j) =>
      h("span", { class: `gwt__line${j && (c.name || c.lines[0].keyword.startsWith("Scenario")) ? " gwt__line--step" : ""}` },
        ...highlighted(line.text, marks[j], line.keyword))));
  }

  // Text with its marked words wrapped in <mark>. The hidden text tells screen
  // reader users why a word is marked.
  function highlighted(text, marks, keyword) {
    return S.pieces(text, marks || []).flatMap((p, i) => {
      if (p.mark) {
        return [h("mark", { class: `hl hl--${p.mark.kind}`, title: p.mark.label },
          p.text, h("span", { class: "visually-hidden" }, ` (${p.mark.label})`))];
      }
      if (i === 0 && keyword && p.text.startsWith(keyword)) return [h("strong", null, keyword), p.text.slice(keyword.length)];
      return [p.text];
    });
  }

  function findings(r) {
    const box = h("div", { class: "findings" }, h("h4", null, "Findings"));
    for (const sev of SEVERITIES) {
      const list = r.findings.filter((f) => f.severity === sev.key);
      if (!list.length) continue;
      box.append(h("h5", { class: `findings__head findings__head--${sev.key}` }, `${sev.heading} (${list.length})`));
      box.append(h("ul", { class: "findings__list" }, ...list.map((f) =>
        h("li", { class: `finding finding--${f.severity}` },
          h("p", { class: "finding__title" }, h("span", { class: "finding__icon", "aria-hidden": "true" }, sev.icon), f.title),
          h("p", { class: "finding__reason" }, f.reason),
          f.suggestion ? h("p", { class: "finding__try" }, h("strong", null, "Try this: "), f.suggestion) : "",
          where(r.story, f)))));
    }
    return box;
  }

  // Where a finding is. Problems and things worth a look get a "Go to"
  // button for each place, which selects those lines in the text box.
  function where(story, f) {
    if (!f.where.length) return "";
    const places = f.severity === "good" ? [] : f.where.filter((place) => S.placeLines(story, place));
    if (!places.length) return h("p", { class: "finding__where" }, `Found in ${f.where.join(", ")}`);
    return h("p", { class: "finding__where" }, ...places.map((place) => {
      const go = h("button", { type: "button", class: "link", "aria-label": `Go to ${place} of story ${story.number} in the text box` }, `Go to ${place}`);
      go.addEventListener("click", () => goTo(story, place));
      return go;
    }));
  }

  function goTo(story, place) {
    const range = S.textRange(input.value, S.placeLines(story, place));
    if (!range) return;
    input.focus();
    input.setSelectionRange(range.start, range.end);
    revealSelection(range.start);
  }

  // Scrolls the text box so the selected lines show, then brings the box
  // into view. The line's share of the text is close enough for a jump.
  function revealSelection(start) {
    const lines = input.value.split("\n").length;
    const before = input.value.slice(0, start).split("\n").length - 1;
    const top = (before / Math.max(lines, 1)) * input.scrollHeight;
    if (top < input.scrollTop || top > input.scrollTop + input.clientHeight - 40) {
      input.scrollTop = Math.max(0, top - input.clientHeight / 3);
    }
    input.scrollIntoView({ block: "nearest" });
  }

  function invest(r) {
    return h("div", { class: "invest" },
      h("h4", null, "INVEST"),
      h("ul", { class: "invest__grid" }, ...r.invest.map((q) =>
        h("li", { class: `invest__item invest__item--${q.ok ? "ok" : "look"}` },
          h("span", { class: "invest__letter", "aria-hidden": "true" }, q.letter),
          h("span", { class: "invest__name" }, q.name),
          h("span", { class: "invest__status" }, h("span", { "aria-hidden": "true" }, q.ok ? "✓ " : "? "), q.ok ? "Looks fine" : "Worth a look"),
          h("span", { class: "invest__reason" }, q.reason)))),
      h("p", { class: "small" },
        "Text alone can't settle INVEST. Independent, Negotiable and Estimable especially depend on the team's conversation, so treat these marks as prompts."));
  }

  function verdict(v, extra) {
    return h("span", { class: `verdict verdict--${v.key}${extra ? ` ${extra}` : ""}` },
      h("span", { "aria-hidden": "true" }, `${VERDICT_ICONS[v.key]} `), v.label);
  }

  // ---------------------------------------------------------------------------
  // Report

  function report() {
    return S.toMarkdown(checked, { date: new Date() });
  }

  function copyReport(button) {
    if (!checked || !checked.stories.length) return;
    copyText(report(), () => {
      flash(button);
      say("Report copied as Markdown.");
    });
  }

  // HTML for Word, Outlook, Confluence, Jira and Teams, with plain text
  // alongside for places that only take text.
  function copyFormatted(button) {
    if (!checked || !checked.stories.length) return;
    const options = { date: new Date() };
    const plain = S.toPlainText(checked, options);
    const plainOnly = () => copyText(plain, () => {
      flash(button);
      say("Copied as plain text; your browser can't copy formatting.");
    });
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard || !navigator.clipboard.write) return plainOnly();
    let item;
    try {
      item = new ClipboardItem({
        "text/html": new Blob([S.toHtml(checked, options)], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      });
    } catch (e) {
      return plainOnly();
    }
    navigator.clipboard.write([item]).then(() => {
      flash(button);
      say("Report copied with its formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.");
    }, plainOnly);
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  // Shows "Copied" on the button itself for 2 seconds.
  function flash(button) {
    if (!button) return;
    if (!flashTimers.has(button)) flashTimers.set(button, { label: button.textContent, timer: null });
    const state = flashTimers.get(button);
    clearTimeout(state.timer);
    button.textContent = "Copied";
    state.timer = setTimeout(() => {
      button.textContent = state.label;
      flashTimers.delete(button);
    }, 2000);
  }

  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden" });
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (ok) done();
    else say("Your browser blocked copying. Use Download report instead.");
  }

  // The report is made in the page and saved through a Blob link, so it
  // never touches a network.
  function downloadReport() {
    if (!checked || !checked.stories.length) return;
    const url = URL.createObjectURL(new Blob([report()], { type: "text/markdown;charset=utf-8" }));
    const link = h("a", { href: url, download: "story-check.md" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say("Report saved as story-check.md.");
  }

  function say(message) {
    const box = $("report-status");
    box.textContent = message;
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => (box.textContent = ""), 4000);
  }

  // ---------------------------------------------------------------------------

  // Builds an element. Children may be strings (added as text) or nodes.
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, val);
    for (const c of children) {
      if (c === null || c === undefined || c === "") continue;
      el.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // ---------------------------------------------------------------------------
  // Start. This runs last, so everything above is defined first.
  // A #sample=<id> link wins, then your saved work, then the worked example
  // for a first visit. See startState() in state.js.
  // The note starts visible in the page, so showing it doesn't push the tool
  // down after the first paint. Hide it first; the lines below show it again
  // when there is something to say. Nothing is painted in between.
  hideNote();
  // What opens: a share link (#share=…), then stories sent from another tool
  // (#from=…), then a sample link, then saved work, then the example.
  start();

  async function start() {
    // A share link shows the shared stories as a copy, like a sample: they're
    // saved only once they're changed. The project bar offers to save them
    // as a new project. A damaged link leaves the bar's message and opens as usual.
    if (W && W.hasShare()) {
      const shared = await W.receiveShare(TOOL);
      const text = shared ? S.sharedText(shared.data) : null;
      if (text !== null) {
        input.value = text;
        sampleOn = SHARED;
        update();
        showNote("shared");
        return;
      }
      if (shared) tell("That link doesn't hold stories this page can open.");
    }
    // Stories sent from another tool are added after the stories saved in
    // this browser, or become the stories when there are none. They're read
    // once, so a reload doesn't add them again.
    // Damaged saved stories are noted first: reading them removes them.
    const unreadable = S.isUnreadable(store);
    const incoming = H ? H.receive("story-checker") : null;
    const merged = incoming && incoming.format === "stories" ? S.mergeStories(S.savedText(store), incoming.text) : null;
    if (merged && merged.added) {
      const before = S.savedText(store);
      pushUndo(`bringing in stories from ${H.TOOL_NAMES[incoming.from] || "another tool"}`, before, null);
      input.value = merged.text;
      sampleOn = null;
      update();
      saveNow();
      tell(`Brought in ${count(merged.added, "story", "stories")} from ${H.TOOL_NAMES[incoming.from] || "another tool"}. Undo takes ${merged.added === 1 ? "it" : "them"} out again.`);
      if (unreadable) showNote("unreadable");
    } else {
      let begin = S.startState({ hash: location.hash, storage: store, samples: S.SAMPLES, defaultId: S.DEFAULT_SAMPLE });
      if (unreadable && begin.from === "example") begin = { from: "unreadable", text: "", note: "unreadable", sampleId: null };
      input.value = begin.text;
      sampleOn = begin.sampleId;
      update();
      showNote(begin.note);
    }
    if (bar) bar.refresh();
  }

  function count(n, one, many) {
    return `${n} ${n === 1 ? one : many || `${one}s`}`;
  }
})();
