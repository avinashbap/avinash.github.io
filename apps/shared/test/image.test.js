const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../image.js");

test("size reads width and height, else the viewBox, else 800 x 600", () => {
  assert.deepEqual(I.size('<svg width="300" height="120"></svg>'), { width: 300, height: 120 });
  assert.deepEqual(I.size("<svg viewBox='0 0 640 480'></svg>"), { width: 640, height: 480 });
  assert.deepEqual(I.size('<svg width="320" viewBox="0 0 640 480"></svg>'), { width: 320, height: 240 });
  assert.deepEqual(I.size('<svg width="100%" viewBox="0,0,200,100"></svg>'), { width: 200, height: 100 });
  assert.deepEqual(I.size("<svg></svg>"), { width: 800, height: 600 });
  assert.deepEqual(I.size(null), { width: 800, height: 600 });
});

test("size reads an element's attributes", () => {
  const el = { getAttribute: (n) => ({ width: "50", height: "", viewBox: "0 0 100 40" })[n] || null };
  assert.deepEqual(I.size(el), { width: 50, height: 20 });
});

test("standalone adds xmlns and pixel size, and refuses what isn't an SVG", () => {
  const out = I.standalone('<svg viewBox="0 0 10 20" width="100%"><rect/></svg>');
  assert.match(out, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 10 20" width="10" height="20">/);
  assert.equal((out.match(/width=/g) || []).length, 1);
  const kept = I.standalone('<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"></svg>');
  assert.equal((kept.match(/xmlns=/g) || []).length, 1);
  assert.match(I.standalone('<svg><use xlink:href="#a"/></svg>'), /xmlns:xlink=/);
  assert.match(I.standalone('<?xml version="1.0"?><svg></svg>'), /<svg xmlns=/);
  assert.throws(() => I.standalone("<div></div>"), /isn't an SVG/);
  assert.throws(() => I.standalone(""), /isn't an SVG/);
});

test("fileName is safe, lower case and never empty", () => {
  assert.equal(I.fileName("Customer returns: Risk heat map"), "customer-returns-risk-heat-map.png");
  assert.equal(I.fileName("Café ✓ plan", "svg"), "cafe-plan.svg");
  assert.equal(I.fileName("../../etc/passwd"), "etc-passwd.png");
  assert.equal(I.fileName(""), "picture.png");
  assert.equal(I.fileName("x".repeat(100)).length, 64);
});

test("canCopy and copy are safe without a browser", async () => {
  assert.equal(I.canCopy(), false);
  assert.equal(await I.copy({}), false);
});
