// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/capacity.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => C.normalize(SAMPLES.find((s) => s.id === id).plan);
const kinds = (r) => r.warnings.map((w) => w.kind);
const person = (over = {}) => ({ name: "Sam", role: "Developer", availability: 100, daysOff: 0, hoursPerDay: 8, ...over });
const plan = (over = {}) => ({ name: "", days: 10, meetingHours: 0, members: [person()], velocity: [30, 30, 30], stories: [], ...over });

test("blankPlan has one person, three empty velocity boxes and no stories", () => {
  const p = C.blankPlan();
  assert.equal(p.members.length, 1);
  assert.deepEqual(p.velocity, ["", "", ""]);
  assert.deepEqual(p.stories, []);
  assert.equal(p.days, 10);
  assert.equal(p.normalDays, 10);
});

test("num reads typed numbers, clamps them and falls back", () => {
  assert.equal(C.num("8", 0, 0, 24), 8);
  assert.equal(C.num(" 80% ", 0, 0, 100), 80);
  assert.equal(C.num("1,5", 0, 0, 100), 1.5);
  assert.equal(C.num("abc", 7, 0, 24), 7);
  assert.equal(C.num("", 7, 0, 24), 7);
  assert.equal(C.num(-3, 7, 0, 24), 0);
  assert.equal(C.num(150, 7, 0, 100), 100);
  assert.equal(C.num(null, 4, 0, 10), 4);
});

test("normalize fills defaults and keeps velocity at three entries", () => {
  const p = C.normalize({ members: [{}], velocity: [10] });
  assert.equal(p.members[0].availability, C.DEFAULTS.availability);
  assert.equal(p.members[0].hoursPerDay, C.DEFAULTS.hoursPerDay);
  assert.deepEqual(p.velocity, [10, "", ""]);
  assert.equal(p.meetingHours, 0);
});

test("normalize keeps blank velocity and drops negative or text velocity", () => {
  assert.deepEqual(C.normalize({ members: [], velocity: ["", -5, "lots", 9] }).velocity, ["", 0, ""]);
});

test("normalize always keeps at least one person", () => {
  assert.equal(C.normalize({ members: [] }).members.length, 1);
  assert.equal(C.normalize(null).members.length, 1);
});

test("normalize caps the team size and trims names", () => {
  const many = Array.from({ length: 80 }, () => person());
  assert.equal(C.normalize({ members: many }).members.length, C.MAX_MEMBERS);
  assert.equal(C.normalize({ members: [person({ name: "  Ann   Lee " })] }).members[0].name, "Ann Lee");
});

test("normalDays defaults to the sprint length", () => {
  assert.equal(C.normalize({ days: 8 }).normalDays, 8);
  assert.equal(C.normalize({ days: 8, normalDays: 10 }).normalDays, 10);
});

test("addMember, removeMember and moveMember", () => {
  let p = C.addMember(plan());
  assert.equal(p.members.length, 2);
  p.members[1].name = "Two";
  p = C.moveMember(p, 1, -1);
  assert.equal(p.members[0].name, "Two");
  assert.equal(C.moveMember(p, 0, -1).members[0].name, "Two");
  p = C.removeMember(p, 0);
  assert.equal(p.members.length, 1);
  assert.equal(p.members[0].name, "Sam");
  assert.equal(C.removeMember(p, 0).members.length, 1);
});

test("addStory and removeStory", () => {
  let p = C.addStory(plan());
  assert.deepEqual(p.stories, [{ name: "", points: "" }]);
  p = C.removeStory(p, 0);
  assert.equal(p.stories.length, 0);
});

test("memberLabel falls back to Person n", () => {
  assert.equal(C.memberLabel({ name: "" }, 2), "Person 3");
  assert.equal(C.memberLabel({ name: "Ann" }, 0), "Ann");
});

test("hours: full time, no meetings", () => {
  assert.equal(C.memberHours(person(), 10, 0).available, 80);
});

test("hours: availability scales the hours", () => {
  assert.equal(C.memberHours(person({ availability: 75 }), 10, 0).available, 60);
});

test("hours: meetings come off before availability", () => {
  // (80 - 10) x 0.5
  assert.equal(C.memberHours(person({ availability: 50 }), 10, 10).available, 35);
});

test("hours: days off reduce hours and the meeting share", () => {
  const h = C.memberHours(person({ daysOff: 5 }), 10, 10);
  assert.equal(h.present, 5);
  assert.equal(h.meetings, 5);
  assert.equal(h.available, 35);
});

test("hours: more days off than the sprint means zero, never negative", () => {
  const h = C.memberHours(person({ daysOff: 12 }), 10, 10);
  assert.equal(h.present, 0);
  assert.equal(h.available, 0);
});

test("hours: meetings bigger than the hours give zero", () => {
  assert.equal(C.memberHours(person({ hoursPerDay: 1 }), 5, 20).available, 0);
});

test("hours: a zero-day sprint gives zero", () => {
  assert.equal(C.memberHours(person(), 0, 5).available, 0);
});

test("hours: ignoring days off gives the normal hours", () => {
  assert.equal(C.memberHours(person({ daysOff: 4 }), 10, 0, true).available, 80);
});

test("hours: part-time hours per day", () => {
  assert.equal(C.memberHours(person({ hoursPerDay: 4 }), 10, 0).available, 40);
});

test("velocityStats ignores blanks", () => {
  assert.deepEqual(C.velocityStats([30, "", 20]), { count: 2, average: 25, low: 20, high: 30 });
  assert.equal(C.velocityStats(["", "", ""]), null);
  assert.equal(C.velocityStats(undefined), null);
});

test("plannedPoints adds numbers and skips blanks", () => {
  assert.equal(C.plannedPoints([{ points: 3 }, { points: "" }, { points: 5 }]), 8);
  assert.equal(C.plannedPoints(null), 0);
});

test("forecast at full capacity equals the average velocity", () => {
  const r = C.forecast(plan({ velocity: [20, 30, 40] }));
  assert.equal(r.percent, 100);
  assert.equal(r.points.expected, 30);
  assert.equal(r.points.low, 20);
  assert.equal(r.points.high, 40);
});

test("forecast scales with capacity", () => {
  const r = C.forecast(plan({ members: [person(), person({ daysOff: 5 })], velocity: [40, 40, 40] }));
  assert.equal(r.total, 120);
  assert.equal(r.normal, 160);
  assert.equal(r.percent, 75);
  assert.equal(r.points.expected, 30);
});

test("a shorter sprint is compared with a normal-length one", () => {
  const r = C.forecast(plan({ days: 8, normalDays: 10 }));
  assert.equal(r.percent, 80);
  assert.equal(r.points.expected, 24);
});

test("forecast without velocity has no points", () => {
  const r = C.forecast(plan({ velocity: ["", "", ""] }));
  assert.equal(r.points, null);
  assert.ok(kinds(r).includes("no-velocity"));
});

test("fewer than three sprints of velocity gives a note", () => {
  const r = C.forecast(plan({ velocity: [30, "", ""] }));
  assert.ok(kinds(r).includes("short-history"));
  assert.match(r.warnings.find((w) => w.kind === "short-history").title, /1 past sprint$/);
});

test("no warnings for a full, normal sprint", () => {
  assert.deepEqual(kinds(C.forecast(plan())), []);
});

test("warns when someone is at zero, and says why", () => {
  const cases = [
    [person({ daysOff: 10 }), /off for the whole sprint/],
    [person({ availability: 0 }), /0% availability/],
    [person({ hoursPerDay: 0 }), /0 hours per day/],
  ];
  for (const [m, why] of cases) {
    const r = C.forecast(plan({ members: [person({ name: "Ok" }), m] }));
    const w = r.warnings.find((x) => x.kind === "zero");
    assert.ok(w, "zero warning");
    assert.match(w.text, why);
  }
});

test("zero warning after meetings eat all hours", () => {
  const r = C.forecast(plan({ meetingHours: 50, members: [person(), person({ name: "Short", hoursPerDay: 2 })] }));
  assert.match(r.warnings.find((x) => x.kind === "zero").text, /after meetings/);
});

test("warns when capacity is below 70% of normal", () => {
  const r = C.forecast(plan({ members: [person({ daysOff: 4 })] }));
  assert.equal(r.percent, 60);
  assert.ok(kinds(r).includes("low"));
});

test("exactly 70% is not low", () => {
  const r = C.forecast(plan({ members: [person({ daysOff: 3 })] }));
  assert.equal(r.percent, 70);
  assert.ok(!kinds(r).includes("low"));
});

test("the low-capacity threshold can be changed", () => {
  const r = C.forecast(plan({ lowCapacity: 90, members: [person({ daysOff: 2 })] }));
  assert.ok(kinds(r).includes("low"));
});

test("a sprint with no days is a problem", () => {
  const r = C.forecast(plan({ days: 0 }));
  assert.ok(kinds(r).includes("no-days"));
  assert.ok(!kinds(r).includes("zero"));
});

test("planned above the forecast is a stretch, above the range is over", () => {
  const base = { velocity: [20, 30, 40] };
  assert.ok(kinds(C.forecast(plan({ ...base, stories: [{ name: "a", points: 35 }] }))).includes("stretch"));
  assert.ok(kinds(C.forecast(plan({ ...base, stories: [{ name: "a", points: 41 }] }))).includes("over"));
  const fits = kinds(C.forecast(plan({ ...base, stories: [{ name: "a", points: 30 }] })));
  assert.ok(!fits.includes("stretch") && !fits.includes("over"));
});

test("stories with no points are not compared", () => {
  const r = C.forecast(plan({ stories: [{ name: "a", points: "" }] }));
  assert.equal(r.hasStories, false);
});

test("summaryLine with and without velocity", () => {
  assert.equal(C.summaryLine(C.forecast(plan())), "80 hours (100% of normal). Forecast 30 points, range 30–30.");
  assert.match(C.summaryLine(C.forecast(plan({ velocity: [] }))), /Add past velocity/);
});

test("toMarkdown has the totals, people, stories and warnings", () => {
  const md = C.toMarkdown(sample("holiday-sprint"));
  assert.match(md, /^# Website relaunch, holiday sprint/);
  assert.match(md, /\| Gus \| Developer \| 80% \| 8 \| 8 \| 0 \|/);
  assert.match(md, /\*\*Total\*\*/);
  assert.match(md, /\| Story \| Points \|/);
  assert.match(md, /## Warnings/);
});

test("toMarkdown escapes pipes", () => {
  const md = C.toMarkdown(plan({ members: [person({ name: "A|B" })] }));
  assert.match(md, /A\\\|B/);
});

test("toMarkdown without stories or velocity leaves those out", () => {
  const md = C.toMarkdown(plan({ velocity: [] }));
  assert.doesNotMatch(md, /Points forecast/);
  assert.doesNotMatch(md, /\| Story/);
});

test("toCSV has a header, a row per person and a total", () => {
  const lines = C.toCSV(sample("five-person-team")).split("\r\n");
  assert.equal(lines[0], "Person,Role,Availability %,Days off,Hours per day,Available hours");
  assert.match(lines[1], /^Alex,Developer,80,0,8,/);
  assert.match(lines[6], /^Total,/);
  assert.ok(lines.some((l) => l.startsWith("Forecast points,")));
  assert.ok(lines.some((l) => l.startsWith("Planned total,32")));
});

test("csvCell quotes and guards against formulas", () => {
  assert.equal(C.csvCell('Say "hi", ok'), '"Say ""hi"", ok"');
  assert.equal(C.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(C.csvCell("@x"), "'@x");
  assert.equal(C.csvCell(5), "5");
});

test("fmt and round", () => {
  assert.equal(C.fmt(12.345), "12.3");
  assert.equal(C.fmt(""), "0");
  assert.equal(C.round(2.5, 0), 3);
});

test("every sample loads and has a unique id", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, ["five-person-team", "holiday-sprint", "shared-team"]);
  for (const s of SAMPLES) assert.deepEqual(C.normalize(s.plan), C.normalize(C.normalize(s.plan)));
});

test("five-person-team sample: near-normal capacity, plan is a stretch", () => {
  const r = C.forecast(sample("five-person-team"));
  assert.equal(r.people.length, 5);
  assert.ok(r.percent >= 90);
  assert.deepEqual(kinds(r), ["stretch"]);
});

test("holiday-sprint sample: someone at zero, low capacity, over planned", () => {
  const r = C.forecast(sample("holiday-sprint"));
  assert.ok(r.percent < 70);
  assert.deepEqual(kinds(r), ["zero", "low", "over"]);
  assert.equal(r.people.find((x) => x.label === "Gus").available, 0);
});

test("samples use only made-up generic names", () => {
  const text = JSON.stringify(SAMPLES);
  assert.doesNotMatch(text, /\b(Inc|Ltd|LLC|Corp)\b/);
});

// Typed numbers: decimal commas, percentages and visible substitutions

test("readNumber reads a decimal comma only with one comma and up to 2 digits after it", () => {
  assert.equal(C.readNumber("1,5"), 1.5);
  assert.equal(C.readNumber("1,25"), 1.25);
  assert.equal(C.readNumber(",5"), 0.5);
  assert.equal(C.readNumber("1,500"), 1500);
  assert.equal(C.readNumber("12,345,678"), 12345678);
  assert.equal(C.readNumber("1,500.5"), 1500.5);
  assert.ok(Number.isNaN(C.readNumber("1,2,3")));
  assert.ok(Number.isNaN(C.readNumber("1,5000")));
});

test("readNumber reads 80% as 80, blank as null and words as NaN", () => {
  assert.equal(C.readNumber(" 80% "), 80);
  assert.equal(C.readNumber("7.5"), 7.5);
  assert.equal(C.readNumber(""), null);
  assert.equal(C.readNumber("   "), null);
  assert.ok(Number.isNaN(C.readNumber("abc")));
  assert.equal(C.readNumber(6), 6);
});

test("a decimal comma is used in the hours", () => {
  const r = C.forecast(plan({ members: [person({ hoursPerDay: "7,5" })] }));
  assert.equal(r.total, 75);
  assert.equal(C.normalize(plan({ members: [person({ daysOff: "1,5" })] })).members[0].daysOff, 1.5);
});

test("readField says why the number used isn't the one typed", () => {
  assert.deepEqual(C.readField("", 10, 0, 60), { value: 10, kind: "blank" });
  assert.deepEqual(C.readField("lots", 8, 0, 24), { value: 8, kind: "invalid" });
  assert.deepEqual(C.readField("120", 80, 0, 100), { value: 100, kind: "high" });
  assert.deepEqual(C.readField("-2", 0, 0, 60), { value: 0, kind: "low" });
  assert.deepEqual(C.readField("80%", 80, 0, 100), { value: 80, kind: "" });
});

test("inputNotes points out cleared and odd fields instead of replacing them quietly", () => {
  const notes = C.inputNotes({ days: "", normalDays: "", meetingHours: "", lowCapacity: "70",
    members: [{ name: "Sam", availability: "", daysOff: "", hoursPerDay: "lots" }, { availability: "120", hoursPerDay: "8" }] });
  const byId = Object.fromEntries(notes.map((n) => [n.id, n]));
  assert.equal(byId.days.hint, "Blank, so using 10");
  assert.equal(byId["normal-days"].hint, "Blank, so using this sprint's 10");
  assert.equal(byId["member-0-availability"].hint, "Blank, so using 80");
  assert.equal(byId["member-0-hoursPerDay"].hint, "Not a number, so using 8");
  assert.equal(byId["member-1-availability"].hint, "Above 100, so using 100");
  assert.match(byId["member-1-availability"].title, /^Person 2's availability is above 100/);
  assert.equal(byId["member-0-availability"].fix.label, "Sam's availability");
  // Blank days off and meeting hours mean none, and a missing field isn't a typed blank.
  assert.equal(byId["member-0-daysOff"], undefined);
  assert.equal(byId.meetings, undefined);
  assert.equal(C.inputNotes({ members: [{}] }).length, 0);
});

test("80% typed in a number field is read as 80, with no note", () => {
  const p = plan({ members: [person({ availability: "80%" })] });
  assert.equal(C.inputNotes(p).length, 0);
  assert.equal(C.normalize(p).members[0].availability, 80);
});

test("velocity and story points that aren't numbers are noted as left out", () => {
  const notes = C.inputNotes(plan({ velocity: ["x", "", 30], stories: [{ name: "Search", points: "big" }] }));
  assert.deepEqual(notes.map((n) => n.id), ["v0", "story-0-points"]);
  assert.equal(notes[0].hint, "Not a number, so it's left out");
  assert.match(notes[1].title, /Points for Search “big” isn't a number/);
});

test("cleared fields show up in the warnings, with the field to go to", () => {
  const r = C.forecast(plan({ days: "", members: [person({ hoursPerDay: "" })] }));
  const input = r.warnings.filter((w) => w.kind === "input");
  assert.deepEqual(input.map((w) => w.fix.id), ["days", "member-0-hoursPerDay"]);
  assert.equal(r.total, 80);
  assert.match(C.toMarkdown(plan({ days: "" })), /Working days this sprint is blank\.\*\* Blank, so using 10\./);
});

test("each warning about a person or field names the input to go to", () => {
  const fixFor = (m) => C.forecast(plan({ members: [person({ name: "Ok" }), m] })).warnings.find((w) => w.kind === "zero").fix;
  assert.deepEqual(fixFor(person({ name: "Ann", daysOff: 10 })), { id: "member-1-daysOff", label: "Ann's days off" });
  assert.deepEqual(fixFor(person({ name: "Ann", availability: 0 })), { id: "member-1-availability", label: "Ann's availability" });
  assert.deepEqual(fixFor(person({ name: "Ann", hoursPerDay: 0 })), { id: "member-1-hoursPerDay", label: "Ann's hours per day" });
  const meetings = C.forecast(plan({ meetingHours: 50, members: [person(), person({ hoursPerDay: 2 })] })).warnings.find((w) => w.kind === "zero");
  assert.equal(meetings.fix.id, "meetings");
  assert.equal(C.forecast(plan({ days: 0 })).warnings.find((w) => w.kind === "no-days").fix.id, "days");
  assert.equal(C.forecast(plan({ velocity: [] })).warnings.find((w) => w.kind === "no-velocity").fix.id, "v0");
  assert.equal(C.forecast(plan({ velocity: [30, "", 30] })).warnings.find((w) => w.kind === "short-history").fix.id, "v1");
  assert.equal(C.forecast(plan({ velocity: [20, 30, 40], stories: [{ name: "a", points: 41 }] })).warnings.find((w) => w.kind === "over").fix.id, "story-0-points");
  assert.equal(C.forecast(plan({ members: [person({ daysOff: 4 })] })).warnings.find((w) => w.kind === "low").fix, null);
});

// Copy formatted

test("toHTML has the heading, summary, team table, stories and warnings", () => {
  const html = C.toHTML(sample("holiday-sprint"));
  assert.match(html, /^<h2>Website relaunch, holiday sprint<\/h2><ul><li>Sprint length:/);
  assert.equal((html.match(/<table /g) || []).length, 2);
  assert.match(html, /<th style="[^"]*background:#eef2f7[^"]*">Person<\/th>/);
  assert.match(html, /<td style="[^"]*">Gus<\/td>/);
  assert.match(html, /<strong>Total<\/strong>/);
  assert.match(html, /<h3>Planned stories<\/h3>/);
  assert.match(html, /<h3>Warnings<\/h3><ul><li><strong>/);
  assert.doesNotMatch(html, /<script|class=/);
});

test("toHTML escapes every piece of typed text", () => {
  const html = C.toHTML(plan({ name: "<script>alert(1)</script>", members: [person({ name: `A&B "Q" 'R'`, role: "<b>" })], stories: [{ name: "<i>x</i>", points: 3 }] }));
  assert.match(html, /<h2>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/h2>/);
  assert.match(html, /A&amp;B &quot;Q&quot; &#39;R&#39;/);
  assert.match(html, /&lt;b&gt;/);
  assert.match(html, /&lt;i&gt;x&lt;\/i&gt;/);
  assert.doesNotMatch(html, /<script>|<b>|<i>/);
});

test("toHTML leaves out stories and warnings when there are none", () => {
  const html = C.toHTML(plan());
  assert.equal((html.match(/<table /g) || []).length, 1);
  assert.doesNotMatch(html, /Planned stories|Warnings/);
});

test("toTSV has the same rows as the CSV, split by tabs", () => {
  const p = sample("five-person-team");
  const tsv = C.toTSV(p).split("\r\n");
  assert.equal(tsv[0], "Person\tRole\tAvailability %\tDays off\tHours per day\tAvailable hours");
  assert.match(tsv[1], /^Alex\tDeveloper\t80\t0\t8\t/);
  assert.equal(tsv.length, C.toCSV(p).split("\r\n").length);
});

test("tsvCell keeps each value in its column and guards against formulas", () => {
  assert.equal(C.tsvCell("a\tb\nc"), "a b c");
  assert.equal(C.tsvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(C.toTSV(plan({ members: [person({ name: "-x", role: "Dev\tLead" })] })).split("\r\n")[1].split("\t").length, 6);
});
