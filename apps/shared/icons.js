/*
 * Tool and stage icons for pages that draw with script (My workspace).
 * Written by tools/apps-chrome.mjs from _includes/tool-icon.html: don't edit
 * by hand, run `node tools/apps-chrome.mjs` instead.
 *
 *   AvinashIcons.make("story-checker", 18)  an <svg> element, or null
 */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const ICONS = {"story-checker":[["rect",{"x":"4","y":"3","width":"16","height":"18","rx":"2"}],["path",{"d":"M4 7.5h16"}],["path",{"d":"m8.5 13.5 2.5 2.5 4.5-5"}]],
    "decision-table-builder":[["rect",{"x":"3","y":"4","width":"18","height":"16","rx":"2"}],["path",{"d":"M3 9.5h18M3 14.75h18M9.5 4v16"}],["path",{"d":"m14 12 1 1 2-2.25","stroke-width":"1.5"}]],
    "text-diagram":[["rect",{"x":"3","y":"3.5","width":"8","height":"6","rx":"1.5"}],["rect",{"x":"13","y":"14.5","width":"8","height":"6","rx":"1.5"}],["path",{"d":"M7 9.5v5.5a2 2 0 0 0 2 2h4"}],["path",{"d":"m11 15 2 2-2 2"}]],
    "backlog-wait":[["path",{"d":"M6.5 3h11M6.5 21h11"}],["path",{"d":"M7.5 3v3a4.5 4.5 0 0 0 9 0V3"}],["path",{"d":"M7.5 21v-3a4.5 4.5 0 0 1 9 0v3"}]],
    "ai-accuracy-explainer":[["circle",{"cx":"12","cy":"12","r":"8.5"}],["circle",{"cx":"12","cy":"12","r":"4.5"}],["circle",{"cx":"12","cy":"12","r":"1","fill":"currentColor"}]],
    "usage-review-sorter":[["path",{"d":"M3.5 5h17l-6.5 7.5v5.5l-4 2v-7.5z"}]],
    "compare-exports":[["path",{"d":"M8 4v15"}],["path",{"d":"m4.5 15.5 3.5 3.5 3.5-3.5"}],["path",{"d":"M16 20V5"}],["path",{"d":"M12.5 8.5 16 5l3.5 3.5"}]],
    "acceptance-criteria-generator":[["path",{"d":"m3.5 6.5 1.75 1.75L8.5 5"}],["path",{"d":"M11.5 7h9"}],["path",{"d":"m3.5 12.5 1.75 1.75L8.5 11"}],["path",{"d":"M11.5 13h9"}],["path",{"d":"M4 19h4M11.5 19h9"}]],
    "traceability-matrix":[["circle",{"cx":"5.5","cy":"6","r":"2.25"}],["circle",{"cx":"18.5","cy":"6","r":"2.25"}],["circle",{"cx":"5.5","cy":"18","r":"2.25"}],["circle",{"cx":"18.5","cy":"18","r":"2.25"}],["path",{"d":"M7.75 6h8.5M7.75 18h8.5M7.2 7.6l9.6 8.8"}]],
    "stakeholder-map":[["circle",{"cx":"9","cy":"8","r":"3.25"}],["path",{"d":"M3 20a6 6 0 0 1 12 0"}],["circle",{"cx":"17","cy":"9","r":"2.5"}],["path",{"d":"M16 14.2a5 5 0 0 1 5 4.8"}]],
    "raci-chart":[["rect",{"x":"3.5","y":"3.5","width":"7","height":"7","rx":"1.5"}],["rect",{"x":"13.5","y":"3.5","width":"7","height":"7","rx":"1.5"}],["rect",{"x":"3.5","y":"13.5","width":"7","height":"7","rx":"1.5"}],["rect",{"x":"13.5","y":"13.5","width":"7","height":"7","rx":"1.5"}],["path",{"d":"m15.25 17 1.5 1.5 2.5-3"}]],
    "notes-to-stories":[["path",{"d":"M14.5 3H6.5a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-12z"}],["path",{"d":"M14.5 3v4.5H19"}],["path",{"d":"M8.5 12h7M8.5 16h4.5"}]],
    "story-map":[["path",{"d":"M3 5h18"}],["rect",{"x":"3.5","y":"8.5","width":"4.5","height":"4","rx":"1"}],["rect",{"x":"9.75","y":"8.5","width":"4.5","height":"4","rx":"1"}],["rect",{"x":"16","y":"8.5","width":"4.5","height":"4","rx":"1"}],["rect",{"x":"3.5","y":"15.5","width":"4.5","height":"4","rx":"1"}],["rect",{"x":"9.75","y":"15.5","width":"4.5","height":"4","rx":"1"}]],
    "prioritization":[["path",{"d":"M5 20V5M10 20V9M15 20v-7M20 20v-4"}]],
    "roadmap":[["path",{"d":"M12 3v18"}],["path",{"d":"M12 5h6.5l2 2.5-2 2.5H12"}],["path",{"d":"M12 12.5H5.5l-2 2.5 2 2.5H12"}],["path",{"d":"M9 21h6"}]],
    "sprint-capacity":[["path",{"d":"M4 17a8 8 0 1 1 16 0"}],["path",{"d":"m12 17 3.5-4.5"}],["path",{"d":"M4 20.5h16"}]],
    "story-splitter":[["path",{"d":"M3 12h6"}],["path",{"d":"M9 12c2 0 3-6 6-6h5"}],["path",{"d":"M9 12c2 0 3 6 6 6h5"}],["path",{"d":"m18 4 2 2-2 2M18 16l2 2-2 2"}]],
    "risk-register":[["path",{"d":"M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"}],["path",{"d":"M12 9.5v4"}],["path",{"d":"M12 17h.01","stroke-width":"2.25"}]],
    "gantt-chart":[["path",{"d":"M3 3.5v17h17.5"}],["rect",{"x":"6","y":"5.5","width":"7","height":"3","rx":"1.5"}],["rect",{"x":"9.5","y":"10.5","width":"9","height":"3","rx":"1.5"}],["rect",{"x":"7.5","y":"15.5","width":"6","height":"3","rx":"1.5"}]],
    "interview-questions":[["path",{"d":"M4.5 4.5h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4H4.5A1.5 1.5 0 0 1 3 15V6a1.5 1.5 0 0 1 1.5-1.5z"}],["path",{"d":"M10 8.75a2 2 0 1 1 2.75 1.85c-.5.2-.75.6-.75 1.15v.5"}],["path",{"d":"M12 14.25h.01","stroke-width":"2.25"}]],
    "release-notes":[["path",{"d":"M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"}],["path",{"d":"M3.5 7.5 12 11.5l8.5-4"}],["path",{"d":"M12 11.5v9"}]],
    "persona":[["circle",{"cx":"12","cy":"12","r":"9"}],["circle",{"cx":"12","cy":"10","r":"3"}],["path",{"d":"M6.5 18.2a6.5 6.5 0 0 1 11 0"}]],
    "discover":[["circle",{"cx":"10.5","cy":"10.5","r":"6.5"}],["path",{"d":"m15.5 15.5 5 5"}]],
    "define":[["path",{"d":"M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5z"}],["path",{"d":"M13.5 7l3 3"}]],
    "plan":[["rect",{"x":"3.5","y":"5","width":"17","height":"15.5","rx":"2"}],["path",{"d":"M3.5 10h17M8 3v4M16 3v4"}],["path",{"d":"M8 14h3M8 17h6"}]],
    "deliver":[["path",{"d":"M5 21V4"}],["path",{"d":"M5 4.5h12l-2.5 4 2.5 4H5"}]]};

  function make(id, size) {
    const shapes = ICONS[id];
    if (!shapes) return null;
    const el = document.createElementNS(NS, "svg");
    const attrs = {
      class: "icon", viewBox: "0 0 24 24", width: size || 20, height: size || 20, fill: "none",
      stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round",
      "aria-hidden": "true", focusable: "false",
    };
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    for (const [tag, a] of shapes) {
      const shape = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(a)) shape.setAttribute(k, v);
      el.appendChild(shape);
    }
    return el;
  }

  window.AvinashIcons = Object.freeze({ make });
})();
