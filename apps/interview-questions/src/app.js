/*
 * The page: holds the agenda being edited, draws the question bank and the
 * agenda, and fills in the export. Everything on screen is built with DOM
 * methods and textContent, never innerHTML, because notes and your own
 * questions are untrusted text.
 *
 * The agenda list is rebuilt only after structural changes (a question
 * added, moved or removed). Typing notes or rewording your own question
 * updates the agenda in place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const Q = window.Interview;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "returns-workshop";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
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
  const storage = Q.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar and meeting

  for (const s of Q.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  for (const m of Q.MEETINGS) $("meeting").append(h("option", { value: m.id }, m.label));
  $("audience").append(h("option", { value: "" }, "Anyone"));
  for (const a of Q.AUDIENCES) $("audience").append(h("option", { value: a.id }, a.label));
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

  $("sample").addEventListener("change", (e) => {
    const s = Q.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.agenda);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own agenda comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(Q.blankAgenda());
    $("search").value = "";
    search = "";
    renderBank();
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with an empty agenda.");
    $("title").focus();
  }

  $("title").addEventListener("input", (e) => {
    agenda.title = e.target.value;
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

  $("minutes").addEventListener("change", (e) => {
    agenda.minutes = Number(e.target.value);
    agenda = Q.normalize(agenda);
    e.target.value = String(agenda.minutes);
    edited();
  });

  $("suggest").addEventListener("click", () => {
    const before = agenda.items.length;
    agenda = Q.addMany(agenda, Q.suggested(agenda.meeting, agenda.audience));
    const added = agenda.items.length - before;
    renderAgenda();
    renderBank();
    changed();
    say(added ? `Added ${count(added, "suggested question")} to the end of your agenda.` : "The suggested questions are already on your agenda.", added ? "ok" : null);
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
    const who = agenda.audience ? ` for ${Q.audienceLabel(agenda.audience).toLowerCase()}s` : "";
    $("bank-count").textContent = list.length ? `Showing ${count(list.length, "question")}${who}.` : `No questions match${who}. Try more topics, another search, or Anyone in step 1.`;
    $("bank").replaceChildren(...groups.map((g) =>
      h("div", { class: "bank-group" },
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
    agenda = Q.addQuestion(agenda, b.dataset.qid);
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
      const text = item.qid
        ? h("p", { class: "item-text", id: `item-text-${i}` }, item.text)
        : ownInput(item, i);
      const notes = h("textarea", { id: `notes-${i}`, class: "notes-box", rows: "3", spellcheck: "true" });
      notes.value = item.notes;
      notes.addEventListener("input", () => {
        agenda.items[i].notes = notes.value;
        edited();
      });
      const tag = item.qid ? Q.topicLabel(item.topic) : `Your own${item.topic ? `, ${Q.topicLabel(item.topic)}` : ""}`;
      return h("li", { class: "item", "data-i": i },
        h("div", { class: "item-head" },
          h("span", { class: "item-no", "aria-hidden": "true" }, `${n}.`),
          h("div", { class: "item-body" }, text, h("span", { class: "tag" }, tag)),
          h("div", { class: "row-actions" },
            button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "up", "data-i": i }, i === 0),
            button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "down", "data-i": i }, i === agenda.items.length - 1),
            button("×", { "aria-label": `× Remove ${label}`, title: "Remove this question", class: "delete", "data-act": "del", "data-i": i }))),
        h("label", { for: `notes-${i}`, class: "notes-label" }, `Notes or answer for question ${n}`),
        notes,
        h("div", { class: "print-notes" }, item.notes));
    }));
    $("agenda-empty").hidden = agenda.items.length > 0;
    refresh();
  }

  function ownInput(item, i) {
    const input = h("input", { type: "text", class: "own-input", id: `item-text-${i}`, autocomplete: "off", "aria-label": `Question ${i + 1}, your own wording` });
    input.value = item.text;
    input.addEventListener("input", () => {
      agenda.items[i].text = input.value;
      edited();
    });
    input.addEventListener("change", () => {
      if (!input.value.trim()) input.value = agenda.items[i].text = "Your question";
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
      agenda = Q.removeItem(agenda, i);
      renderAgenda();
      renderBank();
      changed();
      say(`Removed question ${i + 1}.`);
      const next = document.querySelector(`.item[data-i="${Math.min(i, agenda.items.length - 1)}"] .delete`);
      if (next) next.focus();
      else $("own-text").focus();
      return;
    }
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
    agenda = Q.addCustom(agenda, text, $("own-topic").value);
    $("own-text").value = "";
    renderAgenda();
    changed();
    say(`Added your question as number ${agenda.items.length}.`, "ok");
    $("own-text").focus();
  }

  $("clear-notes").addEventListener("click", () => {
    if (!agenda.items.some((x) => x.notes.trim())) return say("There are no notes to clear.");
    if (!window.confirm("Clear the notes under every question? The questions stay.")) return;
    agenda = Q.clearNotes(agenda);
    renderAgenda();
    changed();
    say("Cleared all notes.");
  });

  $("clear-agenda").addEventListener("click", () => {
    if (!agenda.items.length) return say("The agenda is already empty.");
    if (!window.confirm("Remove every question and its notes from the agenda?")) return;
    agenda.items = [];
    renderAgenda();
    renderBank();
    changed();
    say("Removed all questions.");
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
    missing.textContent = s.missing.length
      ? `Topics a ${Q.meetingLabel(agenda.meeting).toLowerCase()} usually covers that have no question yet: ${s.missing.map(Q.topicLabel).join(", ")}.`
      : "";
    $("print-meta").textContent = `${agenda.title || "Untitled meeting"} · ${Q.meetingLabel(agenda.meeting)} · ${agenda.audience ? Q.audienceLabel(agenda.audience) : "Anyone"} · ${agenda.minutes} minutes`;
    // Printed copies of notes and own questions.
    document.querySelectorAll(".item").forEach((li) => {
      const item = agenda.items[Number(li.dataset.i)];
      if (!item) return;
      li.querySelector(".print-notes").textContent = item.notes;
      const pt = li.querySelector(".print-text");
      if (pt) pt.textContent = item.text;
    });
    renderExport();
  }

  function renderExport() {
    $("export").value = $("format").value === "csv" ? Q.toCSV(agenda) : Q.toMarkdown(agenda);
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
    const csv = $("format").value === "csv";
    const blob = new Blob([$("export").value], { type: csv ? "text/csv" : "text/markdown" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(agenda.title) || "interview-questions"}.${csv ? "csv" : "md"}` });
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
    agenda = Q.normalize(next);
    $("title").value = agenda.title;
    $("meeting").value = agenda.meeting;
    $("audience").value = agenda.audience;
    $("minutes").value = String(agenda.minutes);
    paintTopics();
    renderMeetingHint();
    renderAgenda();
    renderBank();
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
    Q.saveWork(storage, agenda);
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

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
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
  const start = Q.startingPoint(location.hash, storage, Q.SAMPLES, DEFAULT_SAMPLE);
  load(start.agenda);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
