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
  assert.equal(C.num("1,5", 0, 0, 100), 15);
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
  assert.deepEqual(ids, ["five-person-team", "holiday-sprint"]);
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
