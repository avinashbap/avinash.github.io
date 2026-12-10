/*
 * Pictures for slides: turns an SVG drawn by a tool into a PNG to download
 * or copy, in the browser, with no network.
 *
 * The SVG is cloned, the styles the page's stylesheets give it are written
 * onto the clone as presentation attributes (an SVG shown as an image can't see the page's CSS), and
 * the clone is drawn onto a canvas through a data: URL, which the tools'
 * Content Security Policy allows (img-src 'self' data:).
 *
 *   size(svg) -> { width, height }        from width/height or the viewBox
 *   standalone(markup, size?) -> string   adds xmlns, width and height
 *   fileName(name, ext?) -> "story-map.png" (safe, lower case, never empty)
 *   inlineStyles(svgElement) -> a styled clone            (browser only)
 *   toPng(svgOrMarkup, { scale = 2, background = "#FFFFFF" }) -> Promise<Blob>
 *   download(blob, name)                                  (browser only)
 *   copy(blob) -> Promise<boolean>  false when the browser won't copy images
 *   canCopy() -> boolean
 *
 * Runs in the browser (window.AvinashImage) and in Node (require), where
 * only the pure helpers are useful.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AvinashImage = Object.assign(root.AvinashImage || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  // Largest canvas side browsers draw reliably.
  const MAX_SIDE = 8000;
  // The properties that decide how an SVG looks; copying every computed
  // property would make the file huge.
  const PROPS = [
    "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray",
    "stroke-linecap", "stroke-linejoin", "opacity", "font-family", "font-size", "font-weight",
    "font-style", "text-anchor", "dominant-baseline", "letter-spacing", "text-decoration",
    "visibility", "display", "color",
  ];
  // Fonts load from the site, which an SVG image can't reach: fall back to
  // fonts every computer has.
  const FONT_FALLBACK = ', "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif';

  function num(v) {
    const n = parseFloat(String(v == null ? "" : v));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  // Width and height of an SVG element or markup: its width/height
  // attributes in px, else the viewBox, else 800 x 600.
  function size(svg) {
    let w = 0;
    let h = 0;
    let box = "";
    if (typeof svg === "string") {
      const tag = (svg.match(/<svg\b[^>]*>/i) || [""])[0];
      const attr = (name) => {
        const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
        return m ? (m[2] != null ? m[2] : m[3]) : "";
      };
      const pw = attr("width");
      const ph = attr("height");
      w = /%/.test(pw) ? 0 : num(pw);
      h = /%/.test(ph) ? 0 : num(ph);
      box = attr("viewBox");
    } else if (svg && typeof svg.getAttribute === "function") {
      const pw = svg.getAttribute("width") || "";
      const ph = svg.getAttribute("height") || "";
      w = /%/.test(pw) ? 0 : num(pw);
      h = /%/.test(ph) ? 0 : num(ph);
      box = svg.getAttribute("viewBox") || "";
      if ((!w || !h) && typeof svg.getBoundingClientRect === "function") {
        const r = svg.getBoundingClientRect();
        if (!w && r.width) w = r.width;
        if (!h && r.height) h = r.height;
      }
    }
    if (!w || !h) {
      const parts = String(box).trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        if (!w && !h) { w = parts[2]; h = parts[3]; }
        else if (!w) w = (h * parts[2]) / parts[3];
        else h = (w * parts[3]) / parts[2];
      }
    }
    return { width: Math.round(w || 800), height: Math.round(h || 600) };
  }

  // Markup that stands on its own as a file: xmlns plus a pixel width and
  // height on the root element.
  function standalone(markup, dims) {
    const text = String(markup || "").trim();
    if (!/^<svg\b/i.test(text.replace(/^<\?xml[^>]*>\s*/i, ""))) throw new Error("That isn't an SVG picture.");
    const d = dims || size(text);
    return text.replace(/<svg\b([^>]*)>/i, (m, attrs) => {
      let a = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
      if (!/\sxmlns\s*=/.test(a)) a = ` xmlns="${SVG_NS}"${a}`;
      if (/xlink:/.test(text) && !/\sxmlns:xlink\s*=/.test(a)) a += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
      return `<svg${a} width="${d.width}" height="${d.height}">`;
    });
  }

  function fileName(name, ext) {
    const base = String(name || "")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "");
    return `${base || "picture"}.${ext || "png"}`;
  }

  // A clone of the SVG with the look the page's CSS gives it written onto
  // each element, so it looks the same as a standalone image.
  function inlineStyles(svg) {
    const clone = svg.cloneNode(true);
    const src = [svg, ...svg.querySelectorAll("*")];
    const dst = [clone, ...clone.querySelectorAll("*")];
    const view = svg.ownerDocument.defaultView;
    for (let i = 0; i < src.length && i < dst.length; i++) {
      const cs = view.getComputedStyle(src[i]);
      // Presentation attributes, not a style attribute: the tools' Content
      // Security Policy (style-src 'self') refuses inline styles.
      for (const p of PROPS) {
        let v = cs.getPropertyValue(p);
        if (!v) continue;
        if (p === "font-family") v += FONT_FALLBACK;
        dst[i].setAttribute(p, v);
      }
      dst[i].removeAttribute("class");
    }
    // Things a picture shouldn't carry.
    for (const el of clone.querySelectorAll("script, foreignObject, a")) {
      if (el.tagName.toLowerCase() === "a") el.replaceWith(...el.childNodes);
      else el.remove();
    }
    return clone;
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("The picture couldn't be drawn."));
      img.src = url;
    });
  }

  // Draws the SVG (an element on the page, or markup) to a PNG blob.
  async function toPng(svg, options) {
    const o = options || {};
    const isEl = svg && typeof svg === "object" && typeof svg.cloneNode === "function";
    const dims = size(svg);
    let markup;
    if (isEl) {
      const clone = inlineStyles(svg);
      markup = new XMLSerializer().serializeToString(clone);
    } else {
      markup = String(svg || "");
    }
    markup = standalone(markup, dims);
    let scale = Number(o.scale) > 0 ? Number(o.scale) : 2;
    scale = Math.min(scale, MAX_SIDE / dims.width, MAX_SIDE / dims.height);
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(dims.width * scale));
    canvas.height = Math.max(1, Math.round(dims.height * scale));
    const ctx = canvas.getContext("2d");
    const bg = o.background === undefined ? "#FFFFFF" : o.background;
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture couldn't be made."))), "image/png");
    });
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName(String(name || "").replace(/\.png$/i, ""));
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function canCopy() {
    return typeof navigator !== "undefined" && Boolean(navigator.clipboard) &&
      typeof navigator.clipboard.write === "function" && typeof ClipboardItem !== "undefined";
  }

  // Copies a PNG to the clipboard. Resolves false when the browser won't
  // (older browsers, or the page isn't allowed): offer the download then.
  async function copy(blob) {
    if (!canCopy()) return false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return true;
    } catch (e) {
      return false;
    }
  }

  return { SVG_NS, MAX_SIDE, size, standalone, fileName, inlineStyles, toPng, download, copy, canCopy };
});
