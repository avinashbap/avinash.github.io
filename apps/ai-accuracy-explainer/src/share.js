/*
 * Share links for AI Accuracy Explainer. The four counts, the words, the
 * costs and the targets travel in the part of the address after "#", which
 * browsers keep to themselves: it is never sent to a web server, not even the
 * one hosting the page. The same approach as Text to Diagram's share links,
 * copied here so each tool stands on its own.
 *
 * encodeData(object) -> base64url text of the object as UTF-8 JSON
 * decodeData(text)   -> the object again. Throws an Error whose message can be
 *                       shown to people when the text is damaged or too long.
 * toBase64Url(bytes) -> string, fromBase64Url(string) -> Uint8Array
 *
 * src/state.js turns the page's state into a link (#data=...) and back, and
 * checks every value before it reaches the page. Only built-in APIs are used
 * (TextEncoder, TextDecoder, btoa, atob), so Node runs the same code in the
 * tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AccuracyExplainer = Object.assign(root.AccuracyExplainer || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // A link holds a dozen short boxes. Anything far longer isn't one of ours,
  // and reading it could only slow the page down.
  const MAX_LINK = 6000;
  const DAMAGED = "This link is damaged, perhaps cut short when it was copied. Ask for the link again.";

  function encodeData(data) {
    return toBase64Url(new TextEncoder().encode(JSON.stringify(data)));
  }

  function decodeData(text) {
    const s = String(text || "");
    if (s.length > MAX_LINK) throw new Error("This link holds more than the tool can show. Ask for the link again.");
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(s)));
    } catch (e) {
      throw new Error(DAMAGED);
    }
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

  return { encodeData, decodeData, toBase64Url, fromBase64Url, MAX_LINK };
});
