// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { encodeShare, decodeShare, toBase64Url, fromBase64Url } = require("../src/share.js");
const { SAMPLES } = require("../src/samples.js");

test("base64url round-trips any bytes, with no padding or unsafe characters", () => {
  for (let n = 0; n < 40; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + n * 31) % 256);
    const s = toBase64Url(bytes);
    assert.match(s, /^[A-Za-z0-9_-]*$/);
    assert.deepEqual(fromBase64Url(s), bytes);
  }
  assert.throws(() => fromBase64Url("abc$"));
  assert.throws(() => fromBase64Url("A"), "a length that leaves one spare character can't be base64");
});

test("short text goes in the link as it is", async () => {
  const hash = await encodeShare("Customer -> Shop: Place order");
  assert.match(hash, /^t=[A-Za-z0-9_-]+$/);
  assert.equal(await decodeShare(hash), "Customer -> Shop: Place order");
  assert.equal(await decodeShare(`#${hash}`), "Customer -> Shop: Place order", "a leading # is fine");
});

test("non-English text and emoji survive the trip", async () => {
  const text = "Kunde -> Laden: Bestellung für Müller\n顧客 --> 店: 注文 😀";
  assert.equal(await decodeShare(await encodeShare(text)), text);
});

test("longer text is compressed, and every sample comes back exactly", async () => {
  for (const s of SAMPLES) {
    const hash = await encodeShare(s.text);
    assert.match(hash, /^z=/, s.id);
    assert.ok(hash.length < s.text.length, `${s.id} link is shorter than the text`);
    assert.equal(await decodeShare(hash), s.text, s.id);
  }
});

test("without CompressionStream, links are left uncompressed", async () => {
  const saved = globalThis.CompressionStream;
  delete globalThis.CompressionStream;
  try {
    const hash = await encodeShare(SAMPLES[0].text);
    assert.match(hash, /^t=/);
    assert.equal(await decodeShare(hash), SAMPLES[0].text);
  } finally {
    globalThis.CompressionStream = saved;
  }
});

test("a compressed link in a browser that can't decompress gets a clear message", async () => {
  const hash = await encodeShare(SAMPLES[0].text);
  const saved = globalThis.DecompressionStream;
  delete globalThis.DecompressionStream;
  try {
    await assert.rejects(decodeShare(hash), /can't open compressed links/);
  } finally {
    globalThis.DecompressionStream = saved;
  }
});

test("hashes that aren't diagram links are left alone", async () => {
  for (const h of ["", "#", "sample=online-order", "how-private", "t", "x=abc", "t=has spaces"]) {
    assert.equal(await decodeShare(h), null, h);
  }
});

test("damaged links are reported, not half-read", async () => {
  const hash = await encodeShare(SAMPLES[1].text);
  await assert.rejects(decodeShare(hash.slice(0, hash.length - 9)), /damaged/);
  await assert.rejects(decodeShare("z=bm90IGRlZmxhdGU"), /damaged/);
  await assert.rejects(decodeShare("t=A"), /damaged/);
  await assert.rejects(decodeShare(`t=${toBase64Url(Uint8Array.from([0xff, 0xfe]))}`), /damaged/, "not UTF-8");
});

test("links that a chat app percent-encoded still open", async () => {
  const hash = await encodeShare("A -> B: hi");
  assert.equal(await decodeShare(hash.replace("=", "%3D")), "A -> B: hi");
});

test("a small link can't unpack into a huge amount of text", async () => {
  const bomb = await encodeShare("a".repeat(5000000));
  assert.ok(bomb.length < 20000, "it really is small");
  await assert.rejects(decodeShare(bomb), /more text than a diagram can have/);
});
