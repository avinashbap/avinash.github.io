/*
 * The stakeholder map: the model, the power/interest grid, the engagement
 * plan and the exports. Pure functions with no DOM.
 *
 * A map is:
 *   { name: "Project name", people: [ { name, influence 1-5, interest 1-5,
 *     attitude "supportive" | "neutral" | "resistant", notes } ] }
 *
 * Influence and interest of 3 or more count as high, so 3 is the line
 * between the halves of the grid.
 *
 * Runs in the browser (window.StakeholderMap) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StakeholderMap = Object.assign(root.StakeholderMap || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MIN = 1;
  const MAX = 5;
  const HIGH = 3;
  const ATTITUDES = ["supportive", "neutral", "resistant"];
  const ATTITUDE_LABELS = { supportive: "Supportive", neutral: "Neutral", resistant: "Resistant" };

  // In the order the plan lists them: the most attention first.
  const QUADRANTS = [
    {
      id: "manage",
      label: "Manage closely",
      where: "High influence, high interest",
      approach: "Involve them in decisions. Meet them, listen, and agree next steps together.",
      frequency: "Every week",
    },
    {
      id: "satisfied",
      label: "Keep satisfied",
      where: "High influence, low interest",
      approach: "Keep them happy with short, clear updates. Ask for their view on big decisions.",
      frequency: "Every month",
    },
    {
      id: "informed",
      label: "Keep informed",
      where: "Low influence, high interest",
      approach: "Share regular news and give them an easy way to ask questions and give feedback.",
      frequency: "Every two weeks",
    },
    {
      id: "monitor",
      label: "Monitor",
      where: "Low influence, low interest",
      approach: "Check in now and then. Share general news, and watch for changes in their interest.",
      frequency: "Every quarter",
    },
  ];

  function blankPerson() {
    return { name: "", influence: 3, interest: 3, attitude: "neutral", notes: "" };
  }

  function blankMap() {
    return { name: "", people: [] };
  }

  function clampScore(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return HIGH;
    return Math.min(MAX, Math.max(MIN, n));
  }

  function normalizeAttitude(value) {
    const a = String(value == null ? "" : value).trim().toLowerCase();
    return ATTITUDES.includes(a) ? a : "neutral";
  }

  function text(value) {
    return value == null ? "" : String(value);
  }

  function normalizePerson(p) {
    const x = p && typeof p === "object" ? p : {};
    return {
      name: text(x.name),
      influence: clampScore(x.influence),
      interest: clampScore(x.interest),
      attitude: normalizeAttitude(x.attitude),
      notes: text(x.notes),
    };
  }

  function normalize(map) {
    const m = map && typeof map === "object" ? map : {};
    return {
      name: text(m.name),
      people: Array.isArray(m.people) ? m.people.map(normalizePerson) : [],
    };
  }

  function isHigh(score) {
    return clampScore(score) >= HIGH;
  }

  function quadrantId(person) {
    const p = normalizePerson(person);
    const power = isHigh(p.influence);
    const interest = isHigh(p.interest);
    if (power && interest) return "manage";
    if (power) return "satisfied";
    if (interest) return "informed";
    return "monitor";
  }

  function quadrantOf(person) {
    const id = quadrantId(person);
    return QUADRANTS.find((q) => q.id === id);
  }

  // Resistant people with high influence need a plan of their own.
  function isRisk(person) {
    const p = normalizePerson(person);
    return p.attitude === "resistant" && isHigh(p.influence);
  }

  function displayName(person, index) {
    const n = text(person && person.name).trim();
    return n || `Stakeholder ${index + 1}`;
  }

  // People with a name, or any other detail, count. Fully empty rows don't.
  function isEmptyPerson(p) {
    const x = normalizePerson(p);
    return !x.name.trim() && !x.notes.trim();
  }

  function activePeople(map) {
    return normalize(map).people
      .map((p, index) => ({ ...p, index, label: displayName(p, index) }))
      .filter((p) => !isEmptyPerson(p));
  }

  // Groups people by quadrant, in plan order. Within a quadrant: resistant
  // and high influence first, then by influence, then by interest.
  function groupByQuadrant(map) {
    const people = activePeople(map);
    return QUADRANTS.map((q) => ({
      ...q,
      people: people
        .filter((p) => quadrantId(p) === q.id)
        .sort((a, b) => (isRisk(b) - isRisk(a)) || (b.influence - a.influence) || (b.interest - a.interest) || (a.index - b.index)),
    }));
  }

  function risks(map) {
    return activePeople(map).filter(isRisk);
  }

  function summary(map) {
    const people = activePeople(map);
    const counts = { manage: 0, satisfied: 0, informed: 0, monitor: 0 };
    const attitudes = { supportive: 0, neutral: 0, resistant: 0 };
    for (const p of people) {
      counts[quadrantId(p)] += 1;
      attitudes[p.attitude] += 1;
    }
    return { total: people.length, counts, attitudes, risks: people.filter(isRisk).length };
  }

  // Where each person sits on the grid, in a box of size x size. Interest
  // runs left to right, influence bottom to top. People on the same spot are
  // spread around it in a small circle so every dot stays visible.
  function layout(map, size) {
    const s = Number(size) > 0 ? Number(size) : 500;
    const cell = s / MAX;
    const people = activePeople(map);
    const spots = new Map();
    for (const p of people) {
      const key = `${p.interest},${p.influence}`;
      if (!spots.has(key)) spots.set(key, []);
      spots.get(key).push(p);
    }
    const out = [];
    for (const group of spots.values()) {
      group.forEach((p, i) => {
        const cx = (p.interest - 0.5) * cell;
        const cy = s - (p.influence - 0.5) * cell;
        let dx = 0;
        let dy = 0;
        if (group.length > 1) {
          const r = cell * 0.28;
          const angle = (2 * Math.PI * i) / group.length - Math.PI / 2;
          dx = r * Math.cos(angle);
          dy = r * Math.sin(angle);
        }
        out.push({
          index: p.index,
          label: p.label,
          number: people.indexOf(p) + 1,
          x: round(cx + dx),
          y: round(cy + dy),
          quadrant: quadrantId(p),
          attitude: p.attitude,
          risk: isRisk(p),
        });
      });
    }
    return out.sort((a, b) => a.number - b.number);
  }

  function round(n) {
    return Math.round(n * 10) / 10;
  }

  // A sentence a screen reader can use for each dot.
  function describePerson(p, index) {
    const x = normalizePerson(p);
    const q = quadrantOf(x);
    const risk = isRisk(x) ? " Resistant with high influence: plan for this." : "";
    return `${displayName(x, index)}: influence ${x.influence} of 5, interest ${x.interest} of 5, ${ATTITUDE_LABELS[x.attitude].toLowerCase()}. ${q.label}.${risk}`;
  }

  // ---------------------------------------------------------------------------
  // Exports

  function csvCell(value) {
    let s = text(value);
    // Cells that start like a formula are made plain text for spreadsheets.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toCSV(map) {
    const rows = [["Stakeholder", "Influence", "Interest", "Attitude", "Quadrant", "Approach", "How often", "Watch", "Notes"]];
    for (const p of activePeople(map)) {
      const q = quadrantOf(p);
      rows.push([p.label, p.influence, p.interest, ATTITUDE_LABELS[p.attitude], q.label, q.approach, q.frequency, isRisk(p) ? "Resistant, high influence" : "", p.notes]);
    }
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function mdCell(value) {
    return text(value).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
  }

  function toMarkdown(map) {
    const m = normalize(map);
    const lines = [];
    lines.push(`# Stakeholder map${m.name.trim() ? `: ${mdCell(m.name)}` : ""}`, "");
    const people = activePeople(m);
    if (!people.length) {
      lines.push("No stakeholders yet.", "");
      return lines.join("\n");
    }
    lines.push("| Stakeholder | Influence | Interest | Attitude | Quadrant | Notes |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const p of people) {
      const flag = isRisk(p) ? " (watch)" : "";
      lines.push(`| ${mdCell(p.label)}${flag} | ${p.influence} | ${p.interest} | ${ATTITUDE_LABELS[p.attitude]} | ${quadrantOf(p).label} | ${mdCell(p.notes)} |`);
    }
    lines.push("", "## Engagement plan", "");
    for (const g of groupByQuadrant(m)) {
      if (!g.people.length) continue;
      lines.push(`### ${g.label} (${g.where.toLowerCase()})`, "");
      lines.push(`${g.approach} How often: ${g.frequency.toLowerCase()}.`, "");
      for (const p of g.people) lines.push(`- ${mdCell(p.label)}${isRisk(p) ? " (resistant, high influence)" : ""}`);
      lines.push("");
    }
    const r = risks(m);
    if (r.length) {
      lines.push("## Watch closely", "");
      lines.push("Resistant people with high influence can slow or stop the work. Meet them early, learn what worries them, and agree what would help.", "");
      for (const p of r) lines.push(`- ${mdCell(p.label)}${p.notes.trim() ? `: ${mdCell(p.notes)}` : ""}`);
      lines.push("");
    }
    return lines.join("\n");
  }

  function slug(value) {
    return text(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  return {
    MIN, MAX, HIGH, ATTITUDES, ATTITUDE_LABELS, QUADRANTS,
    blankPerson, blankMap, clampScore, normalizeAttitude, normalizePerson, normalize,
    isHigh, quadrantId, quadrantOf, isRisk, displayName, isEmptyPerson, activePeople,
    groupByQuadrant, risks, summary, layout, describePerson,
    csvCell, toCSV, mdCell, toMarkdown, slug,
  };
});
