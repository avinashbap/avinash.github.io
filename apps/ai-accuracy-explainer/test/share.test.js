// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeData, decodeData, toBase64Url, fromBase64Url, MAX_LINK } = require("../src/share.js");

test("data round-trips through link-safe text, accents and symbols included", () => {
  const data = { v: 1, w: ["claims “ünusual” & <odd>", "", "", "", ""], c: ["1", "2", "3", "4"] };
  const text = encodeData(data);
  assert.match(text, /^[A-Za-z0-9_-]+$/, "no +, / or = that would need escaping in an address");
  assert.deepEqual(decodeData(text), data);
});

test("base64url matches standard base64 with the address-safe letters", () => {
  const bytes = new Uint8Array([251, 255, 191, 0, 1]);
  assert.equal(toBase64Url(bytes), Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
  assert.deepEqual([...fromBase64Url(toBase64Url(bytes))], [...bytes]);
  assert.throws(() => fromBase64Url("abc$"));
  assert.throws(() => fromBase64Url("a"));
});

test("damaged and overlong text gives a message people can read", () => {
  assert.throws(() => decodeData("!!!"), /damaged/);
  assert.throws(() => decodeData(toBase64Url(new Uint8Array([0xff, 0xfe]))), /damaged/, "not UTF-8");
  assert.throws(() => decodeData(toBase64Url(new TextEncoder().encode("{not json"))), /damaged/);
  assert.throws(() => decodeData("A".repeat(MAX_LINK + 1)), /more than the tool can show/);
});
