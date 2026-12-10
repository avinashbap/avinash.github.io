// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../handoff.js");

const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);
const MIN = 60 * 1000;

function fakeWindow(href, stored, options) {
  const store = new Map(stored === undefined ? [] : [[H.KEY, stored]]);
  const u = new URL(href);
  const w = {
    replaced: null,
    location: { href, hash: u.hash, pathname: u.pathname, search: u.search, protocol: u.protocol },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        if (options && options.blocked) throw new Error("blocked");
        store.set(k, String(v));
      },
      removeItem: (k) => store.delete(k),
    },
    history: { replaceState: (s, t, url) => { w.replaced = url; } },
    store,
  };
  return w;
}

test("KEY and MAX_AGE are as agreed", () => {
  assert.equal(H.KEY, "avinashba.handoff");
  assert.equal(H.MAX_AGE, 30 * MIN);
});

test("TOOL_NAMES has the 22 hosted tools with their names", () => {
  assert.equal(Object.keys(H.TOOL_NAMES).length, 22);
  assert.equal(H.TOOL_NAMES["story-checker"], "Story Checker");
  assert.equal(H.TOOL_NAMES["raci-chart"], "RACI Chart Maker");
  assert.equal(H.TOOL_NAMES["story-map"], "User Story Map");
  assert.equal(H.TOOL_NAMES.roadmap, "Now, Next, Later Roadmap");
  assert.equal(H.TOOL_NAMES.persona, "Persona and Empathy Map");
  assert.equal(H.TOOL_NAMES["plain-edi"], undefined);
});

test("TOOL_NAMES matches a folder for each tool in apps/", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const apps = path.join(__dirname, "..", "..");
  const folders = fs.readdirSync(apps).filter((d) => d !== "shared" && d !== "workspace" && fs.existsSync(path.join(apps, d, "index.html")));
  assert.deepEqual(folders.sort(), Object.keys(H.TOOL_NAMES).sort());
});

test("make builds a version 1 payload with the time it was made", () => {
  const p = H.make({ from: "notes-to-stories", to: "story-checker", label: "3 stories", format: "stories", text: "As a…", data: { n: 3 } }, NOW);
  assert.deepEqual(p, { v: 1, from: "notes-to-stories", to: "story-checker", label: "3 stories", format: "stories", text: "As a…", data: { n: 3 }, at: NOW });
});

test("make fills blanks and stamps the current time by default", () => {
  const before = Date.now();
  const p = H.make({ from: "a", to: "b" });
  assert.equal(p.text, "");
  assert.equal(p.label, "");
  assert.equal(p.data, null);
  assert.ok(p.at >= before && p.at <= Date.now());
});

test("accept takes a good payload for this tool", () => {
  const json = JSON.stringify(H.make({ from: "stakeholder-map", to: "raci-chart", format: "lines", text: "Ana\nBen" }, NOW));
  const p = H.accept(json, "raci-chart", NOW + 5 * MIN);
  assert.equal(p.text, "Ana\nBen");
  assert.equal(p.from, "stakeholder-map");
  assert.equal(p.format, "lines");
});

test("accept also takes a payload object", () => {
  const p = H.accept(H.make({ from: "a", to: "roadmap" }, NOW), "roadmap", NOW);
  assert.equal(p.to, "roadmap");
});

test("accept refuses a payload for another tool", () => {
  const json = JSON.stringify(H.make({ from: "a", to: "story-map" }, NOW));
  assert.equal(H.accept(json, "story-checker", NOW), null);
  assert.equal(H.accept(json, "", NOW), null);
});

test("accept refuses a payload more than 30 minutes old, or from the future", () => {
  const json = JSON.stringify(H.make({ from: "a", to: "roadmap" }, NOW));
  assert.ok(H.accept(json, "roadmap", NOW + 30 * MIN));
  assert.equal(H.accept(json, "roadmap", NOW + 30 * MIN + 1), null);
  assert.ok(H.accept(json, "roadmap", NOW - 30 * 1000));
  assert.equal(H.accept(json, "roadmap", NOW - 10 * MIN), null);
});

test("accept refuses bad JSON and the wrong shape", () => {
  assert.equal(H.accept("{not json", "roadmap", NOW), null);
  assert.equal(H.accept("", "roadmap", NOW), null);
  assert.equal(H.accept(null, "roadmap", NOW), null);
  assert.equal(H.accept("[]", "roadmap", NOW), null);
  assert.equal(H.accept(JSON.stringify({ v: 2, from: "a", to: "roadmap", at: NOW }), "roadmap", NOW), null);
  assert.equal(H.accept(JSON.stringify({ v: 1, from: "", to: "roadmap", at: NOW }), "roadmap", NOW), null);
  assert.equal(H.accept(JSON.stringify({ v: 1, from: "a", to: "roadmap", at: "today" }), "roadmap", NOW), null);
});

test("url is relative, and names the page when opened from a file", () => {
  assert.equal(H.url("story-checker", "notes-to-stories", "https:"), "../story-checker/#from=notes-to-stories");
  assert.equal(H.url("story-checker", "notes-to-stories", "file:"), "../story-checker/index.html#from=notes-to-stories");
});

test("send stores the payload and opens the receiver", () => {
  const w = fakeWindow("https://avinashba.com/apps/notes-to-stories/");
  assert.equal(H.send({ from: "notes-to-stories", to: "story-map", format: "csv", text: "Activity,Step,Story,Release\n" }, w), true);
  const stored = JSON.parse(w.store.get(H.KEY));
  assert.equal(stored.v, 1);
  assert.equal(stored.to, "story-map");
  assert.equal(stored.format, "csv");
  assert.equal(typeof stored.at, "number");
  assert.equal(w.location.href, "../story-map/#from=notes-to-stories");
});

test("send says no when storage is blocked or the receiver isn't a tool", () => {
  const blocked = fakeWindow("https://avinashba.com/apps/persona/", undefined, { blocked: true });
  assert.equal(H.send({ from: "persona", to: "story-checker", text: "x" }, blocked), false);
  assert.equal(blocked.location.href, "https://avinashba.com/apps/persona/");
  const w = fakeWindow("https://avinashba.com/apps/persona/");
  assert.equal(H.send({ from: "persona", to: "nowhere", text: "x" }, w), false);
  assert.equal(w.store.size, 0);
});

test("receive takes the payload once and cleans the address", () => {
  const json = JSON.stringify(H.make({ from: "stakeholder-map", to: "raci-chart", format: "lines", text: "Ana" }));
  const w = fakeWindow("https://avinashba.com/apps/raci-chart/?x=1#from=stakeholder-map", json);
  const p = H.receive("raci-chart", w);
  assert.equal(p.text, "Ana");
  assert.equal(w.store.has(H.KEY), false);
  assert.equal(w.replaced, "/apps/raci-chart/?x=1");
  assert.equal(H.receive("raci-chart", w), null, "nothing the second time");
});

test("receive does nothing without #from= in the address", () => {
  const json = JSON.stringify(H.make({ from: "a", to: "raci-chart" }));
  const w = fakeWindow("https://avinashba.com/apps/raci-chart/#sample=team", json);
  assert.equal(H.receive("raci-chart", w), null);
  assert.equal(w.store.has(H.KEY), true, "left for the page it's meant for");
  assert.equal(w.replaced, null);
});

test("receive removes a payload meant for another tool and returns null", () => {
  const json = JSON.stringify(H.make({ from: "a", to: "story-map" }));
  const w = fakeWindow("https://avinashba.com/apps/raci-chart/#from=a", json);
  assert.equal(H.receive("raci-chart", w), null);
  assert.equal(w.store.has(H.KEY), false);
  assert.equal(w.replaced, "/apps/raci-chart/");
});

test("receive refuses a payload from a different sender than the address says", () => {
  const json = JSON.stringify(H.make({ from: "persona", to: "story-checker" }));
  const w = fakeWindow("https://avinashba.com/apps/story-checker/#from=notes-to-stories", json);
  assert.equal(H.receive("story-checker", w), null);
});

test("receive copes with no payload and blocked storage", () => {
  const w = fakeWindow("file:///C:/site/apps/roadmap/index.html#from=prioritization");
  assert.equal(H.receive("roadmap", w), null);
  assert.equal(w.replaced, "/C:/site/apps/roadmap/index.html");
  const broken = fakeWindow("https://avinashba.com/apps/roadmap/#from=prioritization");
  broken.localStorage.getItem = () => { throw new Error("blocked"); };
  assert.equal(H.receive("roadmap", broken), null);
});

test("make adds the sender's project when the workspace is on the page", () => {
  globalThis.AvinashWorkspace = { project: () => ({ id: "p-k3j9x2ab", uid: "p-k3j9x2ab", name: "Returns" }) };
  try {
    const p = H.make({ from: "notes-to-stories", to: "story-map", text: "x" }, NOW);
    assert.equal(p.project, "p-k3j9x2ab");
    assert.equal(H.accept(JSON.stringify(p), "story-map", NOW).project, undefined, "accept leaves it out");
    globalThis.AvinashWorkspace = { project: () => { throw new Error("broken"); } };
    assert.equal("project" in H.make({ from: "a", to: "b" }, NOW), false);
  } finally {
    delete globalThis.AvinashWorkspace;
  }
  assert.equal("project" in H.make({ from: "a", to: "b" }, NOW), false, "no workspace, no project");
});

test("send stores the project with the payload", () => {
  const w = fakeWindow("https://avinashba.com/apps/notes-to-stories/");
  globalThis.AvinashWorkspace = { project: () => ({ id: "default" }) };
  try {
    assert.equal(H.send({ from: "notes-to-stories", to: "story-map", text: "x" }, w), true);
  } finally {
    delete globalThis.AvinashWorkspace;
  }
  assert.equal(JSON.parse(w.store.get(H.KEY)).project, "default");
});

test("receive tells the workspace where a good payload came from, and only then", () => {
  const calls = [];
  const json = JSON.stringify(H.make({ from: "stakeholder-map", to: "raci-chart", format: "lines", text: "Ana" }));
  const w = fakeWindow("https://avinashba.com/apps/raci-chart/#from=stakeholder-map", json);
  w.AvinashWorkspace = { noteArrival: (from, to) => calls.push([from, to]) };
  assert.equal(H.receive("raci-chart", w).text, "Ana");
  assert.deepEqual(calls, [["stakeholder-map", "raci-chart"]]);

  const wrong = fakeWindow("https://avinashba.com/apps/raci-chart/#from=persona", json);
  wrong.AvinashWorkspace = w.AvinashWorkspace;
  assert.equal(H.receive("raci-chart", wrong), null);
  const old = fakeWindow("https://avinashba.com/apps/raci-chart/#from=a", JSON.stringify(H.make({ from: "a", to: "raci-chart" }, Date.now() - 31 * MIN)));
  old.AvinashWorkspace = w.AvinashWorkspace;
  assert.equal(H.receive("raci-chart", old), null);
  assert.equal(calls.length, 1);

  const broken = fakeWindow("https://avinashba.com/apps/raci-chart/#from=stakeholder-map", json);
  broken.AvinashWorkspace = { noteArrival: () => { throw new Error("full"); } };
  assert.equal(H.receive("raci-chart", broken).text, "Ana", "a failing note doesn't stop the hand-off");
});
