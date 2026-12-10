// Run with: node --test
// Meeting mode statuses, several audiences in one agenda, Copy invite and
// Duplicate for another interview.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Q = require("../src/interview.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => Q.normalize(SAMPLES.find((s) => s.id === id).agenda);
const withItems = (...ids) => Q.addMany(Q.blankAgenda(), ids);

// ---------------------------------------------------------------------------
// Statuses

test("the three statuses and their labels", () => {
  assert.deepEqual(Q.STATUSES.map((s) => s.id), ["asked", "skipped", "later"]);
  assert.equal(Q.statusLabel("asked"), "Asked");
  assert.equal(Q.statusLabel("skipped"), "Skipped");
  assert.equal(Q.statusLabel("later"), "Follow up later");
  assert.equal(Q.statusLabel(""), "Not asked yet");
  assert.equal(Q.statusLabel("nonsense"), "Not asked yet");
});

test("setStatus sets and clears a status without changing the agenda it was given", () => {
  const a = withItems("goals-1", "goals-2");
  const b = Q.setStatus(a, 1, "later");
  assert.equal(b.items[1].status, "later");
  assert.equal(a.items[1].status, undefined);
  assert.equal(Q.setStatus(b, 1, "").items[1].status, undefined);
  assert.equal(Q.setStatus(b, 1, "bogus").items[1].status, undefined);
  assert.deepEqual(Q.setStatus(a, 9, "asked"), a, "a bad index changes nothing");
});

test("statuses and audiences survive saving, and unknown ones are dropped", () => {
  let a = Q.setStatus(withItems("goals-1", "rules-1"), 0, "asked");
  a = Q.setItemAudience(a, 1, "T");
  const back = Q.parseWork(Q.serializeWork(a));
  assert.equal(back.items[0].status, "asked");
  assert.equal(back.items[1].audience, "T");
  const odd = Q.normalize({ items: [{ qid: "goals-1", status: "done", audience: "X" }] });
  assert.deepEqual(odd.items[0], { qid: "goals-1", topic: "goals", text: Q.QUESTIONS.find((q) => q.id === "goals-1").text, notes: "" });
});

test("work saved before statuses and audiences still loads, as not asked and for everyone", () => {
  const raw = JSON.stringify({ version: 1, agenda: { title: "Old", meeting: "workshop", audience: "E", minutes: 60, date: "2025-11-03", attendees: "Sam", topics: [],
    items: [{ qid: "rules-1", topic: "rules", text: "x", notes: "An answer" }, { qid: "", topic: "data", text: "Own one", notes: "" }] } });
  const a = Q.parseWork(raw);
  assert.equal(a.items.length, 2);
  for (const x of a.items) {
    assert.equal("status" in x, false);
    assert.equal("audience" in x, false);
    assert.equal(Q.itemAudienceLabel(x), "Everyone");
  }
  assert.equal(Q.toCSV(a).split("\r\n")[1], "1,Business rules,What decides whether a request is approved or turned down?,Question bank,Everyone,,An answer");
  assert.equal(Q.meetingProgress(a, null, 0).line, "Question 1 of 2, 0 asked");
  assert.match(Q.toPlainText(a), /Audience: Subject matter expert\n/);
});

// ---------------------------------------------------------------------------
// Meeting mode's progress

test("meetingProgress says where you are and what's been asked", () => {
  let a = withItems("goals-1", "goals-2", "goals-3", "goals-4");
  a = Q.setStatus(a, 0, "asked");
  a = Q.setStatus(a, 1, "asked");
  a = Q.setStatus(a, 2, "skipped");
  const p = Q.meetingProgress(a, [0, 1, 2, 3], 3);
  assert.equal(p.line, "Question 4 of 4, 2 asked, 1 skipped");
  assert.deepEqual(p.counts, { asked: 2, skipped: 1, later: 0, open: 1 });
  a = Q.setStatus(a, 3, "later");
  assert.equal(Q.meetingProgress(a, [0, 1, 2, 3], 0).line, "Question 1 of 4, 2 asked, 1 skipped, 1 to follow up");
});

test("meetingProgress counts only the questions being run, and keeps the position in range", () => {
  const a = Q.setStatus(withItems("goals-1", "goals-2", "goals-3"), 0, "asked");
  assert.equal(Q.meetingProgress(a, [1, 2], 0).line, "Question 1 of 2, 0 asked");
  assert.equal(Q.meetingProgress(a, [1, 2], 9).number, 2);
  assert.equal(Q.meetingProgress(a, [1, 2], -3).number, 1);
  assert.equal(Q.meetingProgress(a, [], 0).total, 0);
  assert.equal(Q.meetingProgress(Q.blankAgenda(), null, 0).line, "No questions to ask.");
});

// ---------------------------------------------------------------------------
// Several audiences

test("questions added for an audience are tagged with it; none or Anyone means everyone", () => {
  const a = Q.addQuestion(Q.blankAgenda(), "goals-1", "S");
  assert.equal(a.items[0].audience, "S");
  assert.equal("audience" in Q.addQuestion(Q.blankAgenda(), "goals-1", "").items[0], false);
  assert.equal(Q.addCustom(Q.blankAgenda(), "Mine?", "data", "U").items[0].audience, "U");
  const many = Q.addMany(Q.blankAgenda(), Q.suggested("kickoff", "S"), "S");
  assert.ok(many.items.every((x) => x.audience === "S"));
});

test("an agenda can mix audiences and show one at a time, with the questions for everyone", () => {
  let a = Q.addMany(Q.blankAgenda(), ["goals-1", "goals-2"], "S");
  a = Q.addMany(a, ["process-1", "process-2"], "U");
  a = Q.addQuestion(a, "acceptance-1");
  assert.deepEqual(Q.itemAudiences(a), ["S", "U"]);
  assert.deepEqual(Q.forAudience(a, "S"), [0, 1, 4]);
  assert.deepEqual(Q.forAudience(a, "U"), [2, 3, 4]);
  assert.deepEqual(Q.forAudience(a, ""), [0, 1, 2, 3, 4]);
  assert.deepEqual(Q.forAudience(a, "T"), [4]);
  assert.equal(Q.setItemAudience(a, 0, "").items[0].audience, undefined);
  assert.equal(Q.setItemAudience(a, 0, "E").items[0].audience, "E");
});

test("the exports say who each question is for and list the audiences", () => {
  let a = Q.addQuestion(Q.blankAgenda(), "goals-1", "S");
  a = Q.addQuestion(a, "process-1", "U");
  a = Q.setStatus(a, 0, "asked");
  assert.match(Q.toMarkdown(a), /- \*\*Audience:\*\* Sponsor, End user\n/);
  assert.match(Q.toMarkdown(a), /### 1\. .*\n\n_Goals and success · For: Sponsor · Asked_\n/);
  assert.match(Q.toMarkdown(a), /### 2\. .*\n\n_Current process · For: End user_\n/);
  assert.match(Q.toCSV(a), /\r\n1,Goals and success,[^\r]*,Question bank,Sponsor,Asked,\r\n2,Current process,[^\r]*,Question bank,End user,,\r\n$/);
  assert.match(Q.printMeta(a), / · Sponsor, End user · /);
});

// ---------------------------------------------------------------------------
// Exports, pack and comment items carry the statuses

test("questions to follow up are listed under Actions and follow-ups in every export", () => {
  const a = sample("returns-workshop");
  const md = Q.toMarkdown(a);
  assert.match(md, /## Actions and follow-ups\n\n- Follow up question 4: Who can override a rule, and do they have to give a reason\?\n- Follow up question 5: Do we refund the delivery charge, and in which cases\?\n- \n/);
  assert.match(Q.toPlainText(a), /Actions and follow-ups\n- Follow up question 4: /);
  assert.match(Q.toHTML(a), /<ul><li>Follow up question 4: [^<]*<\/li><li>Follow up question 5: /);
  assert.match(Q.toHTML(Q.blankAgenda()), /No questions yet/);
  const html = Q.toHTML(Q.setStatus(Q.addCustom(Q.blankAgenda(), "<b>bold</b>?", ""), 0, "later"));
  assert.match(html, /Follow up question 1: &lt;b&gt;bold&lt;\/b&gt;\?/);
});

test("pack and comment items include the statuses", () => {
  const a = sample("invoice-walkthrough");
  const p = Q.pack(Q.serializeWork(a));
  assert.match(p.markdown, /9 questions, 8 with notes, 7 asked, 1 skipped, 1 to follow up, about/);
  assert.match(p.markdown, /^1\. .* _\(Current process · Asked\)_$/m);
  assert.match(p.markdown, /^9\. .* _\(Acceptance and sign-off · Skipped\)_$/m);
  assert.match(p.markdown, /^### To follow up\n\n- Question 5: /m);
  assert.equal((p.markdown.match(/^\d+\. /gm) || []).length, a.items.length, "the follow-up list isn't numbered");
  const labels = Q.commentItems(a).filter((x) => x.line === -1).map((x) => x.label);
  assert.equal(labels[0], `Question 1 (asked): ${a.items[0].text}`);
  assert.equal(labels[4], `Question 5 (follow up later): ${a.items[4].text}`);
  assert.equal(labels[8], `Question 9 (skipped): ${a.items[8].text}`);
  const ids = Q.commentItems(a).map((x) => x.id);
  assert.deepEqual(Q.commentItems(Q.duplicateAgenda(a)).map((x) => x.id), ids.filter((id) => !id.includes("/note:")), "a status doesn't change an item's id");
});

// ---------------------------------------------------------------------------
// Copy invite

test("the invite has the subject, date, length, attendees, purpose and the sections with timings", () => {
  const a = Q.normalize({ ...sample("returns-workshop"), date: "2026-03-04" });
  const text = Q.inviteText(a);
  assert.equal(text, [
    "Subject: Returns process workshop",
    "",
    "Date: 4 March 2026",
    "Length: 90 minutes",
    "Attendees: Returns team lead, two customer service advisers, IT support analyst",
    "",
    "Purpose: A requirements workshop with subject matter experts and IT and support, to talk about current process, business rules, exceptions and errors, data, integrations and acceptance and sign-off.",
    "",
    "Agenda",
    "- Welcome and introductions (5 minutes)",
    "- Current process: 1 question (about 7 minutes)",
    "- Business rules: 4 questions (about 28 minutes)",
    "- Exceptions and errors: 3 questions (about 21 minutes)",
    "- Data: 1 question (about 7 minutes)",
    "- Integrations: 1 question (about 7 minutes)",
    "- Acceptance and sign-off: 1 question (about 7 minutes)",
    "- Wrap up and next steps (5 minutes)",
    "",
    "If you have examples, documents or screens that show how the work is done today, please bring them.",
    "",
  ].join("\n"));
  assert.doesNotMatch(text, /weekly batch|Asked|Follow up/, "no notes or statuses go into an invite");
});

test("the invite leaves out what isn't known and fits the meeting's length", () => {
  const empty = Q.inviteText(Q.blankAgenda());
  assert.equal(empty, "Subject: Kickoff questions\n\nLength: 60 minutes\n\nPurpose: A kickoff with the sponsor.\n\nIf you have examples, documents or screens that show how the work is done today, please bring them.\n");
  const own = Q.inviteText(Q.normalize({ meeting: "review", audience: "", minutes: 30, items: [{ text: "Anything else?" }, { text: "Who signs off?" }] }));
  assert.match(own, /Purpose: A review\.\n/);
  assert.match(own, /- Other questions: 2 questions \(about 20 minutes\)\n/);
  for (const s of SAMPLES) {
    const a = Q.normalize(s.agenda);
    const minutes = [...Q.inviteText(a).matchAll(/\((?:about )?(\d+) minutes?\)/g)].reduce((n, m) => n + Number(m[1]), 0);
    assert.ok(minutes <= a.minutes, `${s.id}: ${minutes} of ${a.minutes}`);
  }
});

// ---------------------------------------------------------------------------
// Duplicate for another interview

test("duplicateAgenda keeps the questions and clears notes, statuses, date and people", () => {
  const a = Q.normalize({ ...sample("invoice-walkthrough"), audience: "U" });
  const d = Q.duplicateAgenda(a);
  assert.equal(d.title, a.title);
  assert.equal(d.meeting, a.meeting);
  assert.equal(d.minutes, a.minutes);
  assert.deepEqual(d.topics, a.topics);
  assert.equal(d.date, "");
  assert.equal(d.attendees, "");
  assert.deepEqual(d.items.map((x) => x.text), a.items.map((x) => x.text));
  assert.ok(d.items.every((x) => x.notes === "" && !("status" in x)));
  assert.ok(a.items.some((x) => x.status), "the agenda it was given is unchanged");
  const r = Q.duplicateAgenda(sample("returns-workshop"));
  assert.deepEqual(r.items.map((x) => x.audience), sample("returns-workshop").items.map((x) => x.audience), "who each question is for stays");
  assert.equal(Q.handoffPayload(r), null, "no notes left to send");
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page has meeting mode, the audience filter, Copy invite and Duplicate", () => {
  for (const id of ["meeting-start", "mm-exit", "mm-undo", "mm-asked", "mm-skipped", "mm-later", "mm-prev", "mm-next", "copy-invite", "duplicate"]) {
    assert.match(html, new RegExp(`<button type="button" id="${id}"`), id);
  }
  assert.match(html, /<section class="meeting-view" id="meeting-mode" aria-labelledby="mm-title" hidden>/);
  assert.match(html, /<p class="mm-progress" id="mm-progress" role="status"><\/p>/);
  assert.match(html, /<label for="mm-notes"[^>]*>/);
  assert.match(html, /<label for="mm-jump">/);
  assert.match(html, /<label for="agenda-show">Show questions for<\/label>/);
  assert.match(html, /<p class="mm-keys" id="mm-keys">Keys, when you're not typing in the notes:/);
  for (const id of new Set([...app.matchAll(/\$\("([\w-]+)"\)/g)].map((m) => m[1]))) {
    assert.ok(html.includes(`id="${id}"`), `index.html has #${id}`);
  }
});

test("meeting mode's keys leave the notes box and other fields alone", () => {
  const handler = app.slice(app.indexOf('document.addEventListener("keydown"'));
  assert.match(handler, /if \(t === \$\("mm-notes"\)\) \{\s*if \(e\.key === "Escape"\)/);
  assert.match(handler, /t\.closest\("input, textarea, select, \[contenteditable='true'\]"\)\)\) return;/);
  assert.match(handler, /e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey\) return;/);
});

test("audiencePeople names the people in a sentence", () => {
  assert.deepEqual(["S", "U", "E", "T", ""].map(Q.audiencePeople), ["the sponsor", "end users", "subject matter experts", "IT and support", "everyone"]);
});
