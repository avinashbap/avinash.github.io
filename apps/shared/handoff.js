/*
 * Hand-offs: one tool sends its result to another, in the same browser.
 *
 * The sender writes a small payload to this browser's own storage under
 * KEY and opens the other tool with #from=<sender id> in the address. The
 * receiver reads the payload once, removes it, and takes #from=… out of the
 * address, so a refresh doesn't bring the same items in twice. Nothing
 * leaves the computer: storage is local and the address is relative.
 *
 *   KEY, MAX_AGE (milliseconds), TOOL_NAMES
 *   make({ from, to, label, format, text, data }, now?) -> payload
 *     payload: { v: 1, from, to, label, format, text, data, at, project? }
 *     project is the sender's project (AvinashWorkspace.project().id) when
 *     ../shared/workspace.js is on the page, so the receiver opens in the
 *     same project. accept() leaves it out.
 *   accept(json, toolId, now?) -> payload or null   (pure: wrong tool, too
 *     old, from the future or bad JSON give null)
 *   url(to, from, protocol?) -> the relative address of the receiver
 *   send(payload, win?) -> true when it's on its way, false when storage
 *     is blocked or the receiver isn't a known tool
 *   receive(toolId, win?) -> payload or null (and tells AvinashWorkspace
 *     where the work came from, when it's on the page)
 *
 * Runs in the browser (window.AvinashHandoff) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AvinashHandoff = Object.assign(root.AvinashHandoff || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const KEY = "avinashba.handoff";
  const MAX_AGE = 30 * 60 * 1000;
  // A payload stamped a little in the future is fine (clocks are adjusted);
  // one far in the future isn't.
  const FUTURE_SLACK = 60 * 1000;
  const HASH = "#from=";

  // The tools hosted in apps/, with the names in _data/tools.yml.
  const TOOL_NAMES = Object.freeze({
    "story-checker": "Story Checker",
    "decision-table-builder": "Decision Table Builder",
    "text-diagram": "Text to Diagram",
    "backlog-wait": "Backlog Wait Calculator",
    "ai-accuracy-explainer": "AI Accuracy Explainer",
    "usage-review-sorter": "Usage Review Sorter",
    "compare-exports": "Compare Two Exports",
    "acceptance-criteria-generator": "Acceptance Criteria Generator",
    "traceability-matrix": "Traceability Matrix",
    "stakeholder-map": "Stakeholder Map",
    "raci-chart": "RACI Chart Maker",
    "notes-to-stories": "Notes to Stories",
    "story-map": "User Story Map",
    "prioritization": "Prioritization Calculator",
    "roadmap": "Now, Next, Later Roadmap",
    "sprint-capacity": "Sprint Capacity Planner",
    "story-splitter": "Story Splitter",
    "risk-register": "Risk Register",
    "gantt-chart": "Gantt Chart Maker",
    "interview-questions": "Interview Question Builder",
    "release-notes": "Release Notes Formatter",
    "persona": "Persona and Empathy Map",
  });

  function make(fields, now) {
    const f = fields || {};
    const p = {
      v: 1,
      from: str(f.from),
      to: str(f.to),
      label: str(f.label),
      format: str(f.format),
      text: str(f.text),
      data: f.data === undefined ? null : f.data,
      at: typeof now === "number" && isFinite(now) ? now : Date.now(),
    };
    const ws = workspace();
    if (ws && typeof ws.project === "function") {
      try {
        const id = ws.project().id;
        if (typeof id === "string" && id) p.project = id;
      } catch (e) {
        // Without it the receiver opens in its own project.
      }
    }
    return p;
  }

  function accept(json, toolId, now) {
    let p = json;
    if (typeof json === "string") {
      try {
        p = JSON.parse(json);
      } catch (e) {
        return null;
      }
    }
    if (!p || typeof p !== "object" || Array.isArray(p)) return null;
    if (p.v !== 1 || !toolId || p.to !== toolId || typeof p.from !== "string" || !p.from) return null;
    if (typeof p.at !== "number" || !isFinite(p.at)) return null;
    const t = typeof now === "number" && isFinite(now) ? now : Date.now();
    if (t - p.at > MAX_AGE || p.at - t > FUTURE_SLACK) return null;
    return {
      v: 1,
      from: p.from,
      to: p.to,
      label: str(p.label),
      format: str(p.format),
      text: str(p.text),
      data: p.data === undefined ? null : p.data,
      at: p.at,
    };
  }

  // On the site the folder's address opens the tool. Opened from a
  // downloaded copy (file://), a folder shows a file listing, so the page
  // is named.
  function url(to, from, protocol) {
    const page = protocol === "file:" ? "index.html" : "";
    return `../${encodeURIComponent(to)}/${page}${HASH}${encodeURIComponent(from)}`;
  }

  function send(payload, win) {
    const w = win || (typeof window !== "undefined" ? window : null);
    const p = make(payload);
    if (!w || !p.from || !Object.prototype.hasOwnProperty.call(TOOL_NAMES, p.to)) return false;
    try {
      w.localStorage.setItem(KEY, JSON.stringify(p));
    } catch (e) {
      return false;
    }
    w.location.href = url(p.to, p.from, w.location.protocol);
    return true;
  }

  // Only a page opened with #from=<id> looks for a payload. The payload is
  // removed whether or not it's for this tool, and #from=… leaves the
  // address so a refresh or a bookmark doesn't repeat the hand-off.
  function receive(toolId, win) {
    const w = win || (typeof window !== "undefined" ? window : null);
    if (!w || !w.location) return null;
    const hash = String(w.location.hash || "");
    if (!hash.startsWith(HASH)) return null;
    let from = "";
    try {
      from = decodeURIComponent(hash.slice(HASH.length));
    } catch (e) {
      from = "";
    }
    let raw = null;
    try {
      raw = w.localStorage.getItem(KEY);
      w.localStorage.removeItem(KEY);
    } catch (e) {
      raw = null;
    }
    try {
      w.history.replaceState(null, "", w.location.pathname + w.location.search);
    } catch (e) {
      // The address keeps #from=…; the payload is gone, so nothing repeats.
    }
    const p = accept(raw, toolId);
    if (!p || p.from !== from) return null;
    const ws = workspace(w);
    if (ws && typeof ws.noteArrival === "function") {
      try {
        ws.noteArrival(p.from, toolId);
      } catch (e) {
        // Only the "Came from" line in the project bar is missed.
      }
    }
    return p;
  }

  // ../shared/workspace.js, when the page has it.
  function workspace(win) {
    const ws = (win && win.AvinashWorkspace) || (typeof globalThis !== "undefined" ? globalThis.AvinashWorkspace : undefined);
    return ws && typeof ws === "object" ? ws : null;
  }

  function str(v) {
    return v === undefined || v === null ? "" : String(v);
  }

  return { KEY, MAX_AGE, TOOL_NAMES, make, accept, url, send, receive };
});
