// Run with: node --test
// Checks on index.html for the how-to steps, the note and Start over.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");

test("the header has three how-to steps between the introduction and the privacy note", () => {
  const strip = html.match(/<ol class="how-to" aria-label="How to use it">([\s\S]*?)<\/ol>/);
  assert.ok(strip, "how-to strip is there");
  assert.equal((strip[1].match(/<li>/g) || []).length, 3);
  assert.ok(html.indexOf('class="lede"') < strip.index && strip.index < html.indexOf('class="privacy"'));
});

test("the note sits at the top of main, before the input, showing the example text", () => {
  // It starts visible, so a first visit doesn't jump when the script shows it.
  const main = html.indexOf("<main");
  const note = html.indexOf('<div class="state-note" id="state-note" role="status">');
  assert.ok(main < note && note < html.indexOf('<section class="input"'));
  assert.match(html, /<div class="state-note" id="state-note" role="status">\s*<p id="state-note-text">This is an example, so you can see how it works\. Start over to clear it and use your own\.<\/p>\s*<button type="button" id="state-note-reset">Start over<\/button>/);
});

test("the toolbar has Start over instead of Clear", () => {
  assert.match(html, /<button type="button" id="start-over">Start over<\/button>/);
  assert.doesNotMatch(html, />Clear</);
});

test("state.js loads before app.js", () => {
  const state = html.indexOf('<script src="src/state.js"></script>');
  assert.ok(state > 0 && state < html.indexOf('<script src="src/app.js"></script>'));
});

test("the toolbar has an Undo button that starts disabled, and a place for its messages", () => {
  assert.match(html, /<button type="button" id="start-over">Start over<\/button>\s*<button type="button" id="undo" disabled>Undo<\/button>\s*<span id="tool-status" class="status tool-status" aria-live="polite"><\/span>/);
});

test("the example note has a hidden Back to my work button next to Start over", () => {
  assert.match(html, /<button type="button" id="state-note-reset">Start over<\/button>\s*<button type="button" id="state-note-back" hidden>Back to my work<\/button>\s*<\/div>/);
});

test("Copy formatted sits next to Copy report", () => {
  assert.match(html, /<button type="button" id="copy">Copy report<\/button>\s*<button type="button" id="copy-formatted">Copy formatted<\/button>/);
});

test("the shared import and hand-off scripts load before the tool's own, and exchange.js after check.js", () => {
  const order = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["../shared/workspace.js", "../shared/import.js", "../shared/handoff.js", "src/rules.js", "src/parse.js", "src/check.js", "src/exchange.js", "src/report.js", "src/samples.js", "src/state.js", "src/app.js"]);
});

test("the import panel sits in a Paste or open rows box under the stories", () => {
  assert.match(html, /<details class="imp-details" id="import-details">\s*<summary>Paste or open rows<\/summary>\s*<div id="import-box"><\/div>\s*<\/details>/);
  assert.ok(html.indexOf('id="stories"') < html.indexOf('id="import-details"'));
});

test("every id the page script uses exists", () => {
  const app = readFileSync(join(__dirname, "..", "src", "app.js"), "utf8");
  for (const [, id] of app.matchAll(/\$\("([\w-]+)"\)/g)) assert.match(html, new RegExp(`id="${id}"`), id);
});

test("the page receives hand-offs before it picks a sample or saved work, and sends each story card on", () => {
  const app = readFileSync(join(__dirname, "..", "src", "app.js"), "utf8");
  assert.ok(app.indexOf('H.receive("story-checker")') > 0 && app.indexOf('H.receive("story-checker")') < app.indexOf("S.startState("));
  assert.match(app, /"Split this story"/);
  assert.match(app, /"Write criteria"/);
  assert.match(app, /class: `handoff-card/);
});
