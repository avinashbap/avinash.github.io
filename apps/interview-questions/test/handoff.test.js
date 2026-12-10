// Run with: node --test
// Hand-offs: names from Stakeholder Map become the attendees (receiving),
// and the notes go to Notes to Stories (sending).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Q = require("../src/interview.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");

const sample = (id) => Q.normalize(SAMPLES.find((s) => s.id === id).agenda);

// ---------------------------------------------------------------------------
// Receiving attendees

test("attendeeNames reads one name per line, dropping bullets, blanks and repeats", () => {
  assert.deepEqual(Q.attendeeNames("Finance lead\n\n- Payroll team\r\n2. IT support\nfinance LEAD\n   \n• Internal  audit"), ["Finance lead", "Payroll team", "IT support", "Internal audit"]);
  assert.deepEqual(Q.attendeeNames(""), []);
  assert.deepEqual(Q.attendeeNames(null), []);
});

test("withAttendees replaces the attendees and leaves everything else as it was", () => {
  const before = sample("returns-workshop");
  const { agenda, count } = Q.withAttendees(before, "Project sponsor\nHead of sales");
  assert.equal(count, 2);
  assert.equal(agenda.attendees, "Project sponsor, Head of sales");
  assert.deepEqual({ ...agenda, attendees: before.attendees }, before);
  assert.equal(before.attendees, "Returns team lead, two customer service advisers, IT support analyst", "the agenda it was given is unchanged");
});

test("withAttendees on an empty agenda fills only the attendees", () => {
  const { agenda } = Q.withAttendees(Q.blankAgenda(), "Priya");
  assert.deepEqual(agenda, { ...Q.blankAgenda(), attendees: "Priya" });
});

test("no names leave the attendees alone", () => {
  const before = sample("returns-workshop");
  const r = Q.withAttendees(before, "\n \n");
  assert.equal(r.count, 0);
  assert.deepEqual(r.agenda, before);
});

test("a very long list is cut to what the field holds", () => {
  const names = Array.from({ length: 80 }, (_, i) => `Stakeholder number ${i + 1}`).join("\n");
  const { agenda, count } = Q.withAttendees(Q.blankAgenda(), names);
  assert.equal(count, 80);
  assert.ok(agenda.attendees.length <= 500);
  assert.deepEqual(Q.normalize(agenda), agenda);
});

test("Stakeholder Map's payload arrives as the attendees, end to end through the shared contract", () => {
  const SM = require("../../stakeholder-map/src/map.js");
  const { SAMPLES: MAPS } = require("../../stakeholder-map/src/samples.js");
  const map = MAPS.find((s) => s.id === "expense-claims").map;
  const sent = H.make(SM.handoffPayload(map, "interview-questions"), 1000);
  const got = H.accept(JSON.stringify(sent), "interview-questions", 2000);
  assert.equal(got.from, "stakeholder-map");
  assert.equal(got.format, "lines");
  const { agenda, count } = Q.withAttendees(Q.blankAgenda(), got.text);
  assert.equal(count, map.people.length);
  assert.equal(agenda.attendees, map.people.map((p) => p.name).join(", "));
  assert.equal(H.TOOL_NAMES[got.from], "Stakeholder Map");
});

// ---------------------------------------------------------------------------
// Sending notes

test("noteLines lists every line typed under a question, in order, without the questions", () => {
  const a = Q.normalize({ items: [
    { qid: "", text: "Q1", notes: "First line\n\n  second line  " },
    { qid: "", text: "Q2", notes: "" },
    { qid: "", text: "Q3", notes: "Third" },
  ] });
  assert.deepEqual(Q.noteLines(a), ["First line", "second line", "Third"]);
});

test("the payload carries the notes and the meeting's name for Notes to Stories", () => {
  const a = sample("invoice-walkthrough");
  const p = Q.handoffPayload(a);
  assert.equal(p.from, "interview-questions");
  assert.equal(p.to, "notes-to-stories");
  assert.equal(p.format, "notes");
  assert.deepEqual(p.data, { title: "Supplier invoice approval: how it works today" });
  assert.equal(p.label, "12 note lines from 8 questions");
  assert.equal(p.text, Q.noteLines(a).join("\n"));
  for (const item of a.items) assert.ok(!p.text.includes(item.text), "no question text goes across");
});

test("with no meeting name, the kind of meeting names the notes", () => {
  const a = Q.normalize({ meeting: "workshop", items: [{ qid: "", text: "Q", notes: "A note" }] });
  assert.deepEqual(Q.handoffPayload(a).data, { title: "Requirements workshop notes" });
  assert.equal(Q.handoffPayload(a).label, "1 note line from 1 question");
});

test("there is nothing to send without notes", () => {
  assert.equal(Q.handoffPayload(sample("reporting-interview")), null);
  assert.equal(Q.handoffPayload(Q.blankAgenda()), null);
});

test("the notes payload goes through the shared contract unchanged", () => {
  const p = Q.handoffPayload(sample("returns-workshop"));
  const back = H.accept(JSON.stringify(H.make(p, 10)), "notes-to-stories", 20);
  assert.equal(back.text, p.text);
  assert.deepEqual(back.data, p.data);
  assert.equal(H.TOOL_NAMES[Q.HANDOFF_FROM], "Interview Question Builder");
  assert.equal(H.TOOL_NAMES[Q.HANDOFF_TO], "Notes to Stories");
});

// ---------------------------------------------------------------------------
// The business sample

test("the invoice walkthrough sample was held yesterday and its notes sort into stories, decisions, actions and questions", () => {
  const a = sample("invoice-walkthrough");
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const pad = (x) => String(x).padStart(2, "0");
  assert.equal(a.date, `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  assert.equal(a.meeting, "walkthrough");
  const N = require("../../notes-to-stories/src/notes.js");
  const kinds = new Set(Q.noteLines(a).map((l) => N.classifyLine(l)));
  for (const k of ["story", "decision", "action", "question"]) assert.ok(kinds.has(k), k);
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page loads the shared hand-off script before its own, and every script exists", () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ["../shared/workspace.js", "../shared/handoff.js", "src/questions.js", "src/interview.js", "src/samples.js", "src/app.js"]);
  for (const s of srcs) assert.ok(fs.existsSync(path.join(__dirname, "..", s)), s);
});

test("the Next step box ends the export section with the Notes to Stories button", () => {
  assert.match(html, /<textarea id="export"[^>]*><\/textarea>\s*<section class="handoff-box" id="handoff" aria-labelledby="handoff-title">\s*<h3 class="handoff-title" id="handoff-title">Next step<\/h3>/);
  assert.ok(html.includes(`>${Q.HANDOFF_BUTTON}</button>`));
});

test("a hand-off is looked for at start-up, before the saved work or a sample is chosen", () => {
  const receive = app.indexOf('AvinashHandoff.receive("interview-questions")');
  const start = app.indexOf("Q.startingPoint(location.hash");
  assert.ok(receive > -1 && start > receive);
});

// ---------------------------------------------------------------------------
// Notes to Stories' own merge (read only; tested in its folder)

test("Notes to Stories adds the note lines and takes the meeting name as its title", () => {
  const NS = require("../../notes-to-stories/src/storage.js");
  const p = H.accept(JSON.stringify(H.make(Q.handoffPayload(sample("invoice-walkthrough")), 1)), "notes-to-stories", 2);
  const r = NS.mergeNotes(NS.blankWork(), p.text, p.data.title);
  assert.equal(r.added, 12);
  assert.equal(r.work.title, "Supplier invoice approval: how it works today");
  assert.equal(r.work.notes, p.text);
  const types = new Set(r.work.items.map((x) => x.type));
  for (const t of ["story", "decision", "action", "question"]) assert.ok(types.has(t), t);
});
