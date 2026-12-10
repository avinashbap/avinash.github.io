/*
 * The page: holds the agenda being edited, draws the question bank and the
 * agenda, and fills in the export. Everything on screen is built with DOM
 * methods and textContent, never innerHTML, because notes and your own
 * questions are untrusted text.
 *
 * The agenda list is rebuilt only after structural changes (a question
 * added, moved or removed). Typing notes or rewording a question updates the
 * agenda in place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A sample (a first visit, the picker or a #sample= link) is never
 * saved by itself: the first change to it saves it, after copying the work
 * that was saved before to a backup key and onto the Undo list.
 *
 * Undo keeps a list of earlier agendas: one step before each button that
 * changes the agenda, and one for each field you change and leave.
 *
 * Meeting mode shows one question at a time, large, with its notes and
 * Asked, Skipped and Follow up later. It edits the same agenda (statuses
 * and notes are saved with it, with Undo); the editor is drawn again when
 * you leave it.
 *
 * The agenda is saved in the project this page is on
 * (../shared/workspace.js, which also draws the project bar). A share link
 * (#share=) opens as a shared copy, which behaves like a sample: shown, not
 * saved until it's changed.
 */
(function () {
  "use strict";

  const Q = window.Interview;
  const W = window.AvinashWorkspace || null;
  const TOOL = "interview-questions";
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "returns-workshop";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved agenda couldn't be read, so the page starts with an empty agenda. Anything you add is saved as usual.",
    badLink: "That link doesn't hold an agenda this page can open, so it shows your own work instead.",
  };
  const adoptedMessage = () => `This ${copyKind === "shared" ? "shared copy" : "example"} is now your work. Your earlier work is kept: Undo brings it back.`;
  const MEETING_HINT = {
    kickoff: "A kickoff sets the goals, the people involved, the risks and how sign-off will work.",
    walkthrough: "A process walkthrough follows the work step by step, with the people who do it.",
    workshop: "A requirements workshop digs into the rules, the exceptions, the data and the other systems.",
    review: "A review checks what was built or agreed against what people need, before sign-off.",
  };

  let agenda = Q.blankAgenda();
  let search = "";
  let saveTimer = null;
  let statusTimer = null;
  let sampleOnScreen = false;  // an untouched sample is showing, not your work
  let copyKind = "example";    // what that sample is: "example" or "shared" (from a share link)
  let editStart = null;        // the agenda when focus entered a field, for undoing typed edits
  let holdStatus = false;      // keeps one message on screen for the rest of this turn
  let show = "";               // the agenda shows the questions for these people ("" all); not saved
  let meetingOn = false;       // meeting mode is on screen
  let meetingPos = 0;          // where meeting mode is, in the list of questions it runs
  const undoStack = [];
  const storage = Q.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar and meeting

  for (const s of Q.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  for (const m of Q.MEETINGS) $("meeting").append(h("option", { value: m.id }, m.label));
  $("audience").append(h("option", { value: "" }, "Anyone"));
  for (const a of Q.AUDIENCES) $("audience").append(h("option", { value: a.id }, a.label));
  $("agenda-show").append(h("option", { value: "" }, "Everyone (all questions)"));
  for (const a of Q.AUDIENCES) $("agenda-show").append(h("option", { value: a.id }, a.label));
  $("own-topic").append(h("option", { value: "" }, "No topic"));
  for (const t of Q.TOPICS) $("own-topic").append(h("option", { value: t.id }, t.label));

  for (const t of Q.TOPICS) {
    const id = `topic-${t.id}`;
    const box = h("input", { type: "checkbox", id, value: t.id });
    box.addEventListener("change", () => {
      agenda.topics = Q.TOPIC_IDS.filter((x) => document.getElementById(`topic-${x}`).checked);
      renderBank();
      changed();
    });
    $("topic-boxes").append(h("span", { class: "choice" }, box, h("label", { for: id }, t.label)));
  }

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = Q.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    // An untouched sample isn't your work, so it isn't worth an Undo step.
    const had = !sampleOnScreen && hasWork();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`, JSON.stringify(agenda));
    load(s.agenda);
    sampleOnScreen = true;
    copyKind = "example";
    history.replaceState(null, "", `#sample=${s.id}`);
    showNote(NOTE.example);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back your work." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to an empty agenda, saved at once, so a reload shows the empty
  // agenda and not the example. Undo brings the old one back while the tab
  // is open. The backup copy goes too: on a shared computer, Start over
  // should leave nothing behind.
  function startOver() {
    const kept = adoptSample(true);
    const had = !kept && hasWork();
    if (had) pushUndo("starting over", JSON.stringify(agenda));
    load(Q.blankAgenda());
    $("search").value = "";
    search = "";
    renderBank();
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    Q.clearBackup(storage);
    say(`Started over with an empty agenda.${kept ? " Undo brings back your earlier work." : had ? " Undo brings back the old one." : ""}`);
    $("title").focus();
  }

  $("state-note-back").addEventListener("click", () => {
    const saved = Q.loadWork(storage);
    if (!saved) return;
    load(saved);
    sampleOnScreen = false;
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    refreshBar();
    say("Back to your work.");
    $("title").focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    $("mm-undo").disabled = !undoStack.length;
    if (!last) return;
    sampleOnScreen = false;
    load(JSON.parse(last.json));
    editStart = null;
    changed();
    say(last.done || `Undid ${last.label}.`);
  });

  // Typing shouldn't add an Undo step per key. The agenda as it was when a
  // field got focus becomes one step when the field's change is committed.
  // The field handlers run first, because they sit deeper in the page.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isAgendaField(e.target)) editStart = JSON.stringify(agenda);
  });
  main.addEventListener("change", (e) => {
    if (!isAgendaField(e.target)) return;
    const now = JSON.stringify(agenda);
    if (editStart !== null && now !== editStart) pushUndo("your last edit", editStart);
    editStart = now;
  });

  $("title").addEventListener("input", (e) => {
    agenda.title = e.target.value;
    edited();
  });

  $("attendees").addEventListener("input", (e) => {
    agenda.attendees = e.target.value;
    edited();
  });

  $("date").addEventListener("change", (e) => {
    agenda.date = Q.normalizeDate(e.target.value);
    edited();
  });

  $("meeting").addEventListener("change", (e) => {
    agenda.meeting = e.target.value;
    agenda.topics = Q.meetingTopics(agenda.meeting);
    paintTopics();
    renderMeetingHint();
    renderBank();
    edited();
    say(`The bank now shows the topics for a ${Q.meetingLabel(agenda.meeting).toLowerCase()}.`);
  });

  $("audience").addEventListener("change", (e) => {
    agenda.audience = e.target.value;
    renderBank();
    edited();
  });

  // The printed copy and exports follow the number as it's typed; leaving
  // the field tidies it to a length between 5 and 480 minutes.
  $("minutes").addEventListener("input", (e) => {
    const n = Math.round(Number(e.target.value));
    if (Number.isFinite(n) && n >= 5 && n <= 480) {
      agenda.minutes = n;
      edited();
    }
  });

  $("minutes").addEventListener("change", (e) => {
    agenda.minutes = Number(e.target.value);
    agenda = Q.normalize(agenda);
    e.target.value = String(agenda.minutes);
    edited();
  });

  $("suggest").addEventListener("click", () => {
    const before = agenda.items.length;
    const next = Q.addMany(agenda, Q.suggested(agenda.meeting, agenda.audience), agenda.audience);
    if (next.items.length === before) return say("The suggested questions are already on your agenda.");
    record("adding the suggested questions");
    agenda = next;
    const added = agenda.items.length - before;
    renderAgenda();
    renderBank();
    changed();
    say(`Added ${count(added, "suggested question")} to the end of your agenda. Undo takes them off again.`, "ok");
  });

  function renderMeetingHint() {
    $("meeting-hint").textContent = `${MEETING_HINT[agenda.meeting]} Suggested questions come from: ${Q.meetingTopics(agenda.meeting).map(Q.topicLabel).join(", ")}.`;
  }

  // ---------------------------------------------------------------------------
  // Bank

  $("topics-meeting").addEventListener("click", () => setTopics(Q.meetingTopics(agenda.meeting)));
  $("topics-all").addEventListener("click", () => setTopics([]));

  function setTopics(list) {
    agenda.topics = list;
    paintTopics();
    renderBank();
    changed();
  }

  function paintTopics() {
    for (const t of Q.TOPICS) $(`topic-${t.id}`).checked = agenda.topics.includes(t.id);
  }

  $("search").addEventListener("input", (e) => {
    search = e.target.value;
    renderBank();
  });

  function renderBank() {
    const list = Q.filterQuestions({ topics: agenda.topics, audience: agenda.audience, search });
    const groups = Q.groupByTopic(list);
    const who = agenda.audience ? ` for ${Q.audiencePeople(agenda.audience)}` : "";
    $("bank-count").textContent = list.length ? `Showing ${count(list.length, "question")}${who}.` : `No questions match${who}. Try more topics, another search, or Anyone in step 1.`;
    $("bank").replaceChildren(...groups.map((g) =>
      h("div", { class: "bank-group", "data-topic": g.topic },
        h("h3", { class: "bank-topic" }, `${g.label} (${g.questions.length})`),
        h("ul", { class: "bank-list" }, ...g.questions.map(bankRow)))));
  }

  function bankRow(q) {
    const added = Q.hasQuestion(agenda, q.id);
    const b = h("button", { type: "button", class: "bank-add", "data-qid": q.id, "aria-label": `${added ? "Added" : "Add"}: ${q.text}` }, added ? "Added" : "Add");
    b.disabled = added;
    return h("li", { class: "bank-row" },
      b,
      h("span", { class: "bank-text" }, q.text),
      h("span", { class: "who" }, q.audiences.map(Q.audienceLabel).join(", ")));
  }

  $("bank").addEventListener("click", (e) => {
    const b = e.target.closest(".bank-add");
    if (!b || b.disabled) return;
    if (agenda.items.length >= Q.MAX_ITEMS) return say(`An agenda can have up to ${Q.MAX_ITEMS} questions.`, "warn");
    record("adding a question");
    agenda = Q.addQuestion(agenda, b.dataset.qid, agenda.audience);
    renderAgenda();
    b.disabled = true;
    b.textContent = "Added";
    b.setAttribute("aria-label", `Added: ${b.nextElementSibling.textContent}`);
    // Keep the keyboard in the bank: move to the next question that can be added.
    const next = [...document.querySelectorAll(".bank-add")].find((x) => !x.disabled && (b.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (next) next.focus();
    changed();
    say(`Added question ${agenda.items.length} to your agenda.`, "ok");
  });

  // ---------------------------------------------------------------------------
  // Agenda

  function renderAgenda() {
    const list = $("agenda");
    list.replaceChildren(...agenda.items.map((item, i) => {
      const n = i + 1;
      const label = `Question ${n}`;
      const notes = h("textarea", { id: `notes-${i}`, class: "notes-box", rows: "3", spellcheck: "true" });
      notes.value = item.notes;
      notes.addEventListener("input", () => {
        agenda.items[i].notes = notes.value;
        edited();
      });
      const tag = item.qid ? Q.topicLabel(item.topic) : `Your own${item.topic ? `, ${Q.topicLabel(item.topic)}` : ""}`;
      const mark = h("span", { class: "tag tag--edited" }, "Edited");
      mark.hidden = !Q.isEdited(item);
      const li = h("li", { class: "item", "data-i": i },
        h("div", { class: "item-head" },
          h("span", { class: "item-no", "aria-hidden": "true" }, `${n}.`),
          h("div", { class: "item-body" }, textInput(item, i), h("span", { class: "tag" }, tag), mark, itemMeta(item, i)),
          h("div", { class: "row-actions" },
            button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "up", "data-i": i }, i === 0),
            button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "down", "data-i": i }, i === agenda.items.length - 1),
            button("×", { "aria-label": `× Remove ${label}`, title: "Remove this question", class: "delete", "data-act": "del", "data-i": i }))),
        h("label", { for: `notes-${i}`, class: "notes-label" }, `Notes or answer for question ${n}`),
        notes,
        h("div", { class: "print-notes" }, item.notes));
      li.hidden = !inView(item);
      return li;
    }));
    $("agenda-empty").hidden = agenda.items.length > 0;
    refresh();
  }

  // Who the question is for, and what happened to it in the meeting. On
  // paper it's one line of text.
  function itemMeta(item, i) {
    const n = i + 1;
    const who = h("select", { id: `item-for-${i}`, class: "meta-select" });
    who.append(h("option", { value: "" }, "Everyone"));
    for (const a of Q.AUDIENCES) who.append(h("option", { value: a.id }, a.label));
    who.value = item.audience || "";
    who.addEventListener("change", () => {
      agenda = Q.setItemAudience(agenda, i, who.value);
      $(`item-for-${i}`).closest(".item").hidden = !inView(agenda.items[i]);
      edited();
      if (!inView(agenda.items[i])) say(`Question ${n} is now for ${Q.audiencePeople(agenda.items[i].audience)}, so it's hidden while the agenda shows the questions for ${Q.audiencePeople(show)}.`);
    });
    const status = h("select", { id: `item-status-${i}`, class: "meta-select" });
    status.append(h("option", { value: "" }, Q.statusLabel("")));
    for (const st of Q.STATUSES) status.append(h("option", { value: st.id }, st.label));
    status.value = item.status || "";
    status.addEventListener("change", () => {
      agenda = Q.setStatus(agenda, i, status.value);
      edited();
    });
    return h("span", { class: "item-meta" },
      h("span", { class: "meta-field" }, h("label", { for: `item-for-${i}` }, "For"), who),
      h("span", { class: "meta-field" }, h("label", { for: `item-status-${i}` }, "Status"), status),
      h("span", { class: "print-status" }, printStatus(item)));
  }

  function printStatus(item) {
    return [item.audience ? `For: ${Q.itemAudienceLabel(item)}` : "", item.status ? Q.statusLabel(item.status) : ""].filter(Boolean).join(" · ");
  }

  // ---------------------------------------------------------------------------
  // Several audiences: the agenda can show the questions for one audience
  // (and the ones for everyone). Meeting mode runs the questions on show.

  function inView(item) {
    return !show || !item.audience || item.audience === show;
  }

  $("agenda-show").addEventListener("change", (e) => {
    show = e.target.value;
    document.querySelectorAll(".item").forEach((li) => {
      const item = agenda.items[Number(li.dataset.i)];
      li.hidden = !item || !inView(item);
    });
    refresh();
    say(show ? `Showing the questions for ${Q.audiencePeople(show)} and for everyone.` : "Showing every question.");
  });

  function renderShow() {
    const tagged = Q.itemAudiences(agenda);
    // Worth offering once the agenda has questions for more than one audience.
    const offer = tagged.length > 1 || show !== "";
    $("agenda-show-field").hidden = !offer;
    $("agenda-show").value = show;
    const list = Q.forAudience(agenda, show);
    $("agenda-showing").textContent = offer && show ? `Showing ${list.length} of ${count(agenda.items.length, "question")}.` : "";
    $("meeting-start").disabled = !list.length;
  }

  // Every question can be reworded where it stands. A bank question keeps
  // its topic and shows "Edited"; clearing it brings back the bank's wording.
  function textInput(item, i) {
    const wording = item.qid ? "from the question bank" : "your own wording";
    const input = h("input", { type: "text", class: "own-input", id: `item-text-${i}`, autocomplete: "off", "aria-label": `Question ${i + 1}, ${wording}` });
    input.value = item.text;
    input.addEventListener("input", () => {
      if (agenda.items[i].qid) agenda = Q.setText(agenda, i, input.value);
      else agenda.items[i].text = input.value;
      edited();
    });
    input.addEventListener("change", () => {
      if (!input.value.trim()) {
        if (agenda.items[i].qid) agenda = Q.setText(agenda, i, "");
        else agenda.items[i].text = "Your question";
        input.value = agenda.items[i].text;
      }
      edited();
    });
    return h("span", { class: "own-wrap" }, input, h("span", { class: "print-text" }, item.text));
  }

  $("agenda").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const kind = act.dataset.act;
    if (kind === "del") {
      record(`removing question ${i + 1}`);
      agenda = Q.removeItem(agenda, i);
      renderAgenda();
      renderBank();
      changed();
      say(`Removed question ${i + 1}. Undo brings it back.`);
      const next = document.querySelector(`.item[data-i="${Math.min(i, agenda.items.length - 1)}"] .delete`);
      if (next) next.focus();
      else $("own-text").focus();
      return;
    }
    record("moving a question");
    agenda = Q.moveItem(agenda, i, kind === "up" ? -1 : 1);
    renderAgenda();
    changed();
    const to = i + (kind === "up" ? -1 : 1);
    say(`Moved to number ${to + 1}.`);
    const again = document.querySelector(`button[data-act="${kind}"][data-i="${to}"]`);
    if (again && !again.disabled) again.focus();
    else {
      const other = document.querySelector(`button[data-act="${kind === "up" ? "down" : "up"}"][data-i="${to}"]`);
      if (other) other.focus();
    }
  });

  $("own-add").addEventListener("click", addOwn);
  $("own-text").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addOwn();
    }
  });

  function addOwn() {
    const text = $("own-text").value.trim();
    if (!text) {
      say("Type your question first.", "warn");
      $("own-text").focus();
      return;
    }
    if (agenda.items.length >= Q.MAX_ITEMS) return say(`An agenda can have up to ${Q.MAX_ITEMS} questions.`, "warn");
    record("adding your question");
    agenda = Q.addCustom(agenda, text, $("own-topic").value, agenda.audience);
    $("own-text").value = "";
    renderAgenda();
    changed();
    say(`Added your question as number ${agenda.items.length}.`, "ok");
    $("own-text").focus();
  }

  $("clear-notes").addEventListener("click", () => {
    if (!agenda.items.some((x) => x.notes.trim())) return say("There are no notes to clear.");
    if (!window.confirm("Clear the notes under every question? The questions stay.")) return;
    record("clearing all notes");
    agenda = Q.clearNotes(agenda);
    renderAgenda();
    changed();
    say("Cleared all notes. Undo brings them back.");
  });

  $("clear-agenda").addEventListener("click", () => {
    if (!agenda.items.length) return say("The agenda is already empty.");
    if (!window.confirm("Remove every question and its notes from the agenda?")) return;
    record("removing all questions");
    agenda.items = [];
    renderAgenda();
    renderBank();
    changed();
    say("Removed all questions. Undo brings them back.");
  });

  // The same questions for the next interview, with notes, statuses, the
  // date and the people cleared. The agenda it replaces goes to the backup
  // key and onto the Undo list, like the other replacements.
  $("duplicate").addEventListener("click", () => {
    if (!agenda.items.length) return say("There are no questions to start a new agenda from yet.");
    const wasSample = sampleOnScreen;
    const kept = adoptSample(true);
    if (!kept) pushUndo("starting a new agenda from this one", JSON.stringify(agenda), "Your earlier agenda is back, with its notes.");
    if (!wasSample && hasWork()) Q.saveBackup(storage, agenda);
    load(Q.duplicateAgenda(agenda));
    changed();
    saveNow();
    refreshBar();
    say(`Started a new agenda from this one: the same ${count(agenda.items.length, "question")}, with the notes, statuses, date and people cleared. ${kept || !wasSample ? "Your earlier agenda is kept as a backup, and " : ""}Undo brings it back.`, "ok");
    $("title").focus();
  });

  // ---------------------------------------------------------------------------
  // Summary and export

  function refresh() {
    const s = Q.stats(agenda);
    const status = $("agenda-status");
    status.textContent = Q.summaryLine(agenda);
    status.className = `check-status${s.count ? " check-status--ok" : ""}`;
    const missing = $("missing");
    missing.hidden = !s.count || !s.missing.length;
    // Each topic is a button that goes to where a question for it can be added.
    missing.replaceChildren(...(s.missing.length
      ? [`Topics a ${Q.meetingLabel(agenda.meeting).toLowerCase()} usually covers that have no question yet:`,
        ...s.missing.map((t) => button(`Go to ${Q.topicLabel(t)}`, { class: "go-to", "data-topic": t }))]
      : []));
    $("print-meta").textContent = Q.printMeta(agenda) + (show ? ` · Questions for ${Q.audienceLabel(show)} and everyone` : "");
    renderHandoff();
    renderShow();
    // The printed copy of every question and its notes, and the Edited marks.
    document.querySelectorAll(".item").forEach((li) => {
      const item = agenda.items[Number(li.dataset.i)];
      if (!item) return;
      li.querySelector(".print-notes").textContent = item.notes;
      li.querySelector(".print-text").textContent = item.text;
      li.querySelector(".tag--edited").hidden = !Q.isEdited(item);
      li.querySelector(".print-status").textContent = printStatus(item);
    });
    renderExport();
  }

  // A missing topic: go to its first question in the bank that can be added.
  // If the bank doesn't show the topic, go to the filter that hides it.
  $("missing").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-topic]");
    if (!b) return;
    const topic = b.dataset.topic;
    const group = document.querySelector(`.bank-group[data-topic="${topic}"]`);
    const add = group && [...group.querySelectorAll(".bank-add")].find((x) => !x.disabled);
    if (add) return goTo(add);
    if (agenda.topics.length && !agenda.topics.includes(topic)) {
      say(`Tick ${Q.topicLabel(topic)} to see its questions.`);
      return goTo($(`topic-${topic}`));
    }
    if (search) {
      say("Your search hides this topic's questions.");
      return goTo($("search"));
    }
    say(`Choose Anyone to see every ${Q.topicLabel(topic)} question.`);
    goTo($("audience"));
  });

  function goTo(el) {
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }

  // The printed copy is filled in on every change; this makes sure of it
  // even if the browser prints in the middle of one.
  window.addEventListener("beforeprint", refresh);

  function renderExport() {
    $("export").value = $("format").value === "csv" ? Q.toCSV(agenda) : Q.toMarkdown(agenda);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flashCopied(btn);
      say("Copied.", "ok");
    });
  });

  // HTML and plain text together, so Word, Outlook, Confluence, Jira and
  // Teams keep the headings and lists, or the table for the CSV format, and
  // Excel fills the columns from the tab-separated text.
  $("copy-formatted").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const table = $("format").value === "csv";
    const html = table ? Q.toTableHTML(agenda) : Q.toHTML(agenda);
    const plain = table ? Q.toTSV(agenda) : Q.toPlainText(agenda);
    const plainOnly = () => copyText(plain, () => {
      flashCopied(btn);
      say("Copied as plain text; your browser can't copy formatting.");
    });
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard || !navigator.clipboard.write) return plainOnly();
    const item = new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([plain], { type: "text/plain" }),
    });
    navigator.clipboard.write([item]).then(() => {
      flashCopied(btn);
      say(table ? "Copied the table. Paste it into Excel, Word, Confluence or Jira." : "Copied the agenda with its formatting.", "ok");
    }, plainOnly);
  });

  // fail (optional) runs when nothing could be copied.
  function copyText(text, done, fail) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done, fail));
    else fallbackCopy(text, done, fail);
  }

  function fallbackCopy(text, done, fail) {
    const area = h("textarea", { class: "visually-hidden", "aria-hidden": "true" });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    area.remove();
    if (ok) done();
    else if (fail) fail();
    else say("Couldn't copy. Select the text in the box and press Ctrl+C.", "warn");
  }

  // A plain-text invite for an email or a calendar. When the browser won't
  // copy, the invite goes in the export box, selected, to copy by hand.
  $("copy-invite").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const text = Q.inviteText(agenda);
    copyText(text, () => {
      flashCopied(btn);
      say("Copied the invite. Paste it into an email or a calendar invite.", "ok");
    }, () => {
      const box = $("export");
      box.value = text;
      box.focus();
      box.select();
      say("Couldn't copy, so the invite is in the box below, selected. Press Ctrl+C to copy it.", "warn");
    });
  });

  // "Copied" on the button itself for 2 seconds, where the eye already is.
  function flashCopied(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(btn.copiedTimer);
    btn.copiedTimer = setTimeout(() => (btn.textContent = btn.dataset.label), 2000);
  }

  $("download").addEventListener("click", () => {
    const csv = $("format").value === "csv";
    // The byte-order mark tells Excel the file is UTF-8, so accents and
    // dashes don't turn into junk.
    const blob = csv
      ? new Blob(["\uFEFF" + $("export").value], { type: "text/csv;charset=utf-8" })
      : new Blob([$("export").value], { type: "text/markdown;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(agenda.title) || "interview-questions"}.${csv ? "csv" : "md"}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // Meeting mode: one question at a time, for running the interview

  // The questions meeting mode runs: the ones the agenda shows.
  function meetingList() {
    return Q.forAudience(agenda, show);
  }

  $("meeting-start").addEventListener("click", () => {
    const list = meetingList();
    if (!list.length) return say("Add some questions first.");
    flushSave();
    // Start at the first question nothing has happened to yet.
    const open = list.findIndex((i) => !agenda.items[i].status);
    meetingPos = open < 0 ? 0 : open;
    meetingOn = true;
    document.body.classList.add("in-meeting");
    $("meeting-mode").hidden = false;
    renderMeeting();
    window.scrollTo(0, 0);
    $("mm-title").focus();
  });

  $("mm-exit").addEventListener("click", exitMeeting);

  function exitMeeting() {
    if (!meetingOn) return;
    const i = meetingList()[meetingPos];
    meetingOn = false;
    document.body.classList.remove("in-meeting");
    $("meeting-mode").hidden = true;
    renderAgenda();
    const el = i === undefined ? null : $(`item-text-${i}`);
    if (el) goTo(el);
    else goTo($("meeting-start"));
    say("Back in the editor. The statuses and notes are saved with the agenda.");
  }

  function renderMeeting() {
    const list = meetingList();
    if (!list.length) {
      $("mm-progress").textContent = "There are no questions to ask.";
      $("mm-question").textContent = "";
      $("mm-tag").textContent = "";
      $("mm-notes").value = "";
      for (const id of ["mm-notes", "mm-asked", "mm-skipped", "mm-later", "mm-prev", "mm-next", "mm-jump"]) $(id).disabled = true;
      return;
    }
    meetingPos = Math.min(Math.max(0, meetingPos), list.length - 1);
    const i = list[meetingPos];
    const item = agenda.items[i];
    const p = Q.meetingProgress(agenda, list, meetingPos);
    $("mm-progress").textContent = `${p.line}.`;
    $("mm-number").textContent = `Question ${i + 1}`;
    $("mm-question").textContent = item.text;
    $("mm-tag").textContent = [Q.itemTag(item), `For: ${Q.itemAudienceLabel(item)}`, item.status ? Q.statusLabel(item.status) : "Not asked yet"].join(" · ");
    $("mm-filter").textContent = show ? `Running the questions for ${Q.audiencePeople(show)} and for everyone.` : "";
    const notes = $("mm-notes");
    if (notes.value !== item.notes) notes.value = item.notes;
    $("mm-notes-label").textContent = `Notes or answer for question ${i + 1}`;
    for (const id of ["mm-notes", "mm-asked", "mm-skipped", "mm-later", "mm-jump"]) $(id).disabled = false;
    for (const st of Q.STATUSES) $(`mm-${st.id}`).setAttribute("aria-pressed", String(item.status === st.id));
    $("mm-prev").disabled = meetingPos === 0;
    $("mm-next").disabled = meetingPos === list.length - 1;
    const jump = $("mm-jump");
    jump.replaceChildren(...list.map((j, at) => {
      const x = agenda.items[j];
      const text = x.text.length > 70 ? `${x.text.slice(0, 69)}…` : x.text;
      return h("option", { value: String(at) }, `${j + 1}. ${text}${x.status ? ` (${Q.statusLabel(x.status).toLowerCase()})` : ""}`);
    }));
    jump.value = String(meetingPos);
  }

  function meetingGo(by) {
    const list = meetingList();
    const to = meetingPos + by;
    if (to < 0 || to >= list.length) return;
    meetingPos = to;
    renderMeeting();
  }

  // Marks the question and moves on. Pressing the status it already has
  // takes it off again, and stays.
  function meetingMark(status) {
    const list = meetingList();
    const i = list[meetingPos];
    if (i === undefined) return;
    const off = agenda.items[i].status === status;
    record(off ? `taking the status off question ${i + 1}` : `marking question ${i + 1} ${Q.statusLabel(status).toLowerCase()}`);
    agenda = Q.setStatus(agenda, i, off ? "" : status);
    renderAgenda();
    changed();
    if (!off && meetingPos < list.length - 1) meetingPos += 1;
    renderMeeting();
  }

  $("mm-asked").addEventListener("click", () => meetingMark("asked"));
  $("mm-skipped").addEventListener("click", () => meetingMark("skipped"));
  $("mm-later").addEventListener("click", () => meetingMark("later"));
  $("mm-prev").addEventListener("click", () => {
    meetingGo(-1);
    if ($("mm-prev").disabled) $("mm-next").focus();
  });
  $("mm-next").addEventListener("click", () => {
    meetingGo(1);
    if ($("mm-next").disabled) $("mm-prev").focus();
  });
  $("mm-jump").addEventListener("change", (e) => {
    meetingPos = Number(e.target.value) || 0;
    renderMeeting();
  });
  $("mm-undo").addEventListener("click", () => $("undo").click());

  $("mm-notes").addEventListener("input", (e) => {
    const i = meetingList()[meetingPos];
    if (i === undefined) return;
    agenda.items[i].notes = e.target.value;
    edited();
  });

  // The keys work only while you're not typing: in the notes box every key
  // types, and Esc leaves the box so the keys work again.
  document.addEventListener("keydown", (e) => {
    if (!meetingOn || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t === $("mm-notes")) {
      if (e.key === "Escape") {
        e.preventDefault();
        $("mm-asked").focus();
      }
      return;
    }
    if (t && t.closest && (t.closest("#ws-bar") || t.closest("input, textarea, select, [contenteditable='true']"))) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const act = {
      a: () => meetingMark("asked"),
      s: () => meetingMark("skipped"),
      f: () => meetingMark("later"),
      n: () => meetingGo(1),
      ArrowRight: () => meetingGo(1),
      p: () => meetingGo(-1),
      ArrowLeft: () => meetingGo(-1),
      Escape: exitMeeting,
    }[key];
    if (!act) return;
    e.preventDefault();
    act();
  });

  // ---------------------------------------------------------------------------
  // Next step: the notes, in Notes to Stories (../shared/handoff.js)

  // Without the shared files (a copy of this folder on its own) there is
  // nowhere to send to, so the box stays out of the way.
  $("handoff").hidden = !window.AvinashHandoff;

  $("to-notes-to-stories").addEventListener("click", () => {
    const payload = Q.handoffPayload(agenda);
    if (!payload) return;
    flushSave();
    if (!window.AvinashHandoff || !window.AvinashHandoff.send(payload)) {
      say("Couldn't open Notes to Stories from here, because this browser is blocking the page's storage. Copy the notes from the export instead.", "warn");
    }
  });

  function renderHandoff() {
    const lines = Q.noteLines(agenda).length;
    const questions = agenda.items.filter((x) => x.notes.trim()).length;
    $("to-notes-to-stories").disabled = !lines;
    $("handoff-hint").textContent = lines
      ? `${lines === 1 ? "1 line of notes goes" : `${lines} lines of notes go`} across, from ${count(questions, "question")}.`
      : "Type notes under at least one question first.";
  }

  // Names sent from Stakeholder Map become "Who will be there". They replace
  // what the field held, in the work saved in this browser (or an empty
  // agenda), never in a sample. Earlier work goes to the backup key and on
  // the Undo list first, so Undo brings it back.
  function bringIn(payload) {
    const saved = Q.loadWork(storage);
    const before = saved || Q.blankAgenda();
    const { agenda: next, count: n } = Q.withAttendees(before, payload.text);
    const from = (window.AvinashHandoff.TOOL_NAMES || {})[payload.from] || "another tool";
    if (!n) return false;
    if (!Q.isBlankWork(before)) Q.saveBackup(storage, before);
    pushUndo(`bringing in the people from ${from}`, JSON.stringify(before));
    sampleOnScreen = false;
    load(next);
    hideNote();
    saveNow();
    say(`Brought in ${count(n, "person", "people")} from ${from} as the people who will be there. Undo brings back what you had.`, "ok");
    $("attendees").focus();
    refreshBar();
    return true;
  }

  // ---------------------------------------------------------------------------
  // State

  function load(next) {
    agenda = Q.normalize(next);
    // A filter for people this agenda has no questions for would hide them all.
    if (show && !Q.itemAudiences(agenda).includes(show)) show = "";
    $("title").value = agenda.title;
    $("meeting").value = agenda.meeting;
    $("audience").value = agenda.audience;
    $("minutes").value = String(agenda.minutes);
    $("attendees").value = agenda.attendees;
    $("date").value = agenda.date;
    paintTopics();
    renderMeetingHint();
    renderAgenda();
    renderBank();
    if (meetingOn) renderMeeting();
  }

  function edited() {
    refresh();
    changed();
  }

  // The agenda has been changed by you: the first change to a sample makes
  // it your work (keeping a copy of what was saved before), the note goes,
  // a sample link leaves the address (it would win over your work on
  // reload), and the agenda is saved shortly.
  function changed() {
    adoptSample(false);
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // Called just before a change made with a button, so Undo can go back to
  // the agenda as it is now. On a sample with your work saved behind it,
  // the Undo step is your earlier work instead.
  function record(label) {
    if (!adoptSample(false)) pushUndo(label, JSON.stringify(agenda));
  }

  // The first change to a sample. If work was saved before, copy it to the
  // backup key and put it on the Undo list, and say so. Returns true when
  // earlier work was kept.
  function adoptSample(quiet) {
    if (!sampleOnScreen) return false;
    sampleOnScreen = false;
    const saved = Q.loadWork(storage);
    if (!saved || Q.isBlankWork(saved)) return false;
    Q.saveBackup(storage, saved);
    const json = JSON.stringify(saved);
    const top = undoStack[undoStack.length - 1];
    if (!top || JSON.stringify(Q.normalize(JSON.parse(top.json))) !== json) pushUndo("your earlier work", json, "Your earlier work is back.");
    // The sample as it was isn't worth an Undo step of its own.
    editStart = null;
    if (!quiet) {
      say(adoptedMessage(), "ok");
      holdStatus = true;
      setTimeout(() => (holdStatus = false), 0);
    }
    return true;
  }

  // done: what to say when this step is undone, if "Undid <label>." reads badly.
  function pushUndo(label, json, done) {
    undoStack.push({ label, json, done });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
    $("mm-undo").disabled = false;
  }

  function hasWork() {
    return !Q.isBlankWork(agenda);
  }

  // Fields that edit the agenda. The bank filter, search, your new question
  // and the export controls aren't part of it.
  function isAgendaField(el) {
    return el.matches("input, select, textarea") && Boolean(el.closest("#meeting-fields, #agenda, #meeting-mode"));
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (Q.saveWork(storage, agenda) && W) W.saved(TOOL, { title: agenda.title, summary: Q.workSummary(agenda) });
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

  // "Back to my work" shows only on a sample, when there is work to go back to.
  function showNote(text) {
    $("state-note-text").textContent = text;
    const saved = sampleOnScreen ? Q.loadWork(storage) : null;
    $("state-note-back").hidden = !saved || Q.isBlankWork(saved);
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function say(message, tone) {
    if (holdStatus) return;
    const status = $("status");
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" ? " status--ok" : ""}`;
    status.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), tone === "warn" ? 15000 : 8000);
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function count(n, word, many) {
    return `${n} ${n === 1 ? word : many || `${word}s`}`;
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
  // The project bar (../shared/workspace.js): comments can be about a question
  // or a line of its notes, and Go to takes you there. It works the same
  // without the bar.

  const bar = W ? W.register(TOOL, {
    items: () => Q.commentItems(agenda).map(({ id, label }) => ({ id, label })),
    focusItem(id) {
      const item = Q.commentItems(agenda).find((x) => x.id === id);
      if (item) goToItem(item.index, item.line);
    },
    isSample: () => sampleOnScreen,
    flush: flushSave,
  }) : null;

  function refreshBar() {
    if (bar) bar.refresh();
  }

  // A question's wording, or one line of its notes, selected.
  function goToItem(i, lineNo) {
    if (lineNo < 0) return goTo($(`item-text-${i}`));
    const box = $(`notes-${i}`);
    if (!box) return;
    goTo(box);
    const lines = box.value.split("\n");
    if (lineNo >= lines.length) return;
    const start = lines.slice(0, lineNo).reduce((n, l) => n + l.length + 1, 0);
    box.setSelectionRange(start, start + lines[lineNo].length);
  }

  // ---------------------------------------------------------------------------
  // Start: a share link, then a hand-off from another tool, then a sample
  // link, then the saved work, then the example. The note starts visible in
  // the page; hide it first, then show it again when there's something to
  // say. Nothing is painted in between.
  hideNote();
  if (W && W.hasShare()) W.receiveShare(TOOL).then(begin, () => begin(null));
  else begin(null);

  function begin(shared) {
    const fromLink = shared ? Q.workFrom(shared.data) : null;
    if (fromLink) {
      load(fromLink);
      sampleOnScreen = true;
      copyKind = "shared";
      showNote(NOTE.shared);
      refreshBar();
      return;
    }
    if (shared) say(NOTE.badLink, "warn");
    // A hand-off from another tool comes next: it goes into the saved work.
    const incoming = window.AvinashHandoff ? window.AvinashHandoff.receive("interview-questions") : null;
    if (!incoming || !bringIn(incoming)) {
      const start = Q.startingPoint(location.hash, storage, Q.SAMPLES, DEFAULT_SAMPLE);
      load(start.agenda);
      sampleOnScreen = start.from === "example" || start.from === "link";
      copyKind = "example";
      if (sampleOnScreen) showNote(NOTE.example);
      else if (start.from === "saved") showNote(NOTE.saved);
      else if (start.from === "damaged") showNote(NOTE.damaged);
      if (incoming) say("No names came across, so nothing changed.", "warn");
      refreshBar();
    }
  }
})();
