/*
 * Share links for Text to Diagram. The diagram text travels in the part of
 * the address after "#", which browsers keep to themselves: it is never sent
 * to a web server, not even the one hosting the page.
 *
 * encodeShare(text) -> Promise<string>, the hash without "#":
 *   "t=<base64url>"  the text as UTF-8
 *   "z=<base64url>"  the same after deflate compression, used when the
 *                    browser has CompressionStream and the result is shorter
 * decodeShare(hash) -> Promise<string | null>
 *   null when the hash isn't a diagram link (for example #sample=...).
 *   Rejects with an Error whose message can be shown to people when the link
 *   is damaged or the browser can't decompress it.
 * toBase64Url(bytes) -> string, fromBase64Url(string) -> Uint8Array
 *
 * Only built-in browser APIs are used (TextEncoder, btoa, CompressionStream),
 * and Node 18 or later has them too, so the tests run the same code.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TextDiagram = Object.assign(root.TextDiagram || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // The parser accepts up to 50,000 characters, which is at most 200 KB of
  // UTF-8. Anything bigger can't be a diagram, so decompression stops there:
  // a tiny link can't unpack into gigabytes and freeze the tab.
  const MAX_BYTES = 200000;
  const COMPRESS_FROM = 120; // shorter text doesn't get any smaller

  async function encodeShare(text) {
    const bytes = new TextEncoder().encode(String(text));
    const plain = `t=${toBase64Url(bytes)}`;
    if (bytes.length < COMPRESS_FROM || typeof CompressionStream !== "function") return plain;
    try {
      const packed = `z=${toBase64Url(await pipe(bytes, new CompressionStream("deflate")))}`;
      return packed.length < plain.length ? packed : plain;
    } catch (e) {
      return plain;
    }
  }

  async function decodeShare(hash) {
    let h = String(hash || "").replace(/^#/, "");
    // Some chat apps percent-encode links they pass on.
    try {
      h = decodeURIComponent(h);
    } catch (e) {
      // Leave it as it was; the pattern check below decides.
    }
    const m = h.match(/^([tz])=([A-Za-z0-9_-]*)$/);
    if (!m) return null;
    const damaged = "This link is damaged, perhaps cut short when it was copied. Ask for the link again.";
    let bytes;
    try {
      bytes = fromBase64Url(m[2]);
    } catch (e) {
      throw new Error(damaged);
    }
    if (m[1] === "z") {
      if (typeof DecompressionStream !== "function") {
        throw new Error("This link is compressed, and this browser can't open compressed links. Try a recent version of Chrome, Edge, Firefox or Safari.");
      }
      try {
        bytes = await pipe(bytes, new DecompressionStream("deflate"), MAX_BYTES);
      } catch (e) {
        throw new Error(e && e.tooBig ? "This link holds more text than a diagram can have." : damaged);
      }
    }
    if (bytes.length > MAX_BYTES) throw new Error("This link holds more text than a diagram can have.");
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (e) {
      throw new Error(damaged);
    }
  }

  // Runs bytes through a compression stream. Writing and reading happen at
  // the same time, because a stream stops taking input when nobody reads.
  async function pipe(bytes, stream, limit) {
    const writer = stream.writable.getWriter();
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});
    const reader = stream.readable.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (limit && size > limit) {
        reader.cancel().catch(() => {});
        const err = new Error("too big");
        err.tooBig = true;
        throw err;
      }
      chunks.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }

  // base64url is base64 with - and _ instead of + and /, and no padding, so
  // it can sit in an address without escaping.
  function toBase64Url(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function fromBase64Url(s) {
    if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw new Error("Not base64url");
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - (s.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  return { encodeShare, decodeShare, toBase64Url, fromBase64Url };
});
