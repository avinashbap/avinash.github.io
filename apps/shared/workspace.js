/*
 * Workspace: projects, share links and comments for the tools in apps/.
 *
 * Every tool keeps its work in this browser's own storage. This file groups
 * that work into projects, puts a copy of one tool's work in a link, keeps
 * comments next to the work, and reads and writes the files that carry a
 * project, every project, or a set of comments to another browser. Nothing
 * leaves the computer unless the person downloads a file or copies a link,
 * and a link carries the work after "#", which browsers never send anywhere.
 *
 * Storage (every key starts "avinashba."):
 *   INDEX_KEY  { v: 1, active, author, backupAt, projects: [{ id, uid, name, created }] }
 *     id is the local id used in keys ("default" or "p-" + 8 letters and
 *     digits); uid travels in files and links, so comments find their project.
 *   For each tool and project, with base = dataKey(tool, id):
 *     base               the tool's own saved work, in its own shape
 *     base + ".backup"   earlier work, kept when something replaced it
 *     base + ".meta"     { updated, title, summary, from: [{ tool, at }] }
 *     base + ".comments" [{ id, about: { id, label } | null, text, author, at, resolved, resolvedAt }]
 *   The project "default" ("My work") uses the keys the tools used before
 *   projects existed, so work saved then is simply in "My work".
 *
 * Pure functions take a storage object (getItem, setItem, removeItem, key,
 * length), so the tests run them in Node with a stand-in. They never throw
 * on bad stored data; functions that change something throw an Error with a
 * plain message when it can't be done. The page part (key, project, saved,
 * register, receiveShare, …) runs only in a browser; see README.md.
 *
 * Runs in the browser (window.AvinashWorkspace) and in Node (require). It
 * must load before a tool's own scripts, because a tool's storage key
 * depends on the page's project.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AvinashWorkspace = Object.assign(root.AvinashWorkspace || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const PREFIX = "avinashba.";
  const INDEX_KEY = "avinashba.workspace.v1";
  const DEFAULT_ID = "default";
  const DEFAULT_NAME = "My work";
  const HANDOFF_KEY = "avinashba.handoff";
  const FLASH_KEY = "avinashba.workspace.flash";
  const SHARE_HASH = "#share=";
  const FROM_HASH = "#from=";
  const NEW_OPTION = "__new__";
  const ID_RE = /^p-[a-z0-9]{8}$/;
  const COMMENT_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  const ORPHAN_RE = /^avinashba\.([a-z0-9-]+)\.v1\.(p-[a-z0-9]{8})(\.backup|\.meta|\.comments)?$/;
  const SUFFIXES = ["", ".backup", ".meta", ".comments"];
  const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const HANDOFF_AGE = 30 * 60 * 1000;
  const SAVE_GAP = 1000;

  // Caps on what is kept from files, links and the page. Characters for
  // text, bytes for the file and the unpacked link.
  const LIMITS = Object.freeze({
    name: 80,
    title: 200,
    summary: 120,
    author: 80,
    text: 2000,
    label: 200,
    itemId: 200,
    comments: 500,
    from: 5,
    items: 500,
    file: 10 * 1024 * 1024,
    share: 3 * 1024 * 1024,
    link: 200000,
    longLink: 8000,
  });

  const MESSAGES = Object.freeze({
    full: "This browser didn't let the page save. It may be full, or set to block saving for this site. Download a copy of your work to keep it safe.",
    notOurs: "That isn't a file from these tools. Open a project, workspace or comments file that was downloaded from them.",
    newer: "That file was made by a newer version of these tools. Reload the page and try again.",
    damaged: "Part of that file is damaged, so it can't be opened.",
    tooBig: "That file is too big to open here (over 10 MB).",
    badLink: "This link is damaged or cut short, so it can't be opened. Ask for the link again, or for the project file.",
    bigLink: "This link holds more than these tools can open.",
    oldBrowser: "This browser can't open this kind of link. Try it in an up-to-date browser.",
    noProject: "That project isn't in this browser any more.",
    noName: "Give the project a name.",
  });

  const STAGES = Object.freeze([
    Object.freeze({ id: "discover", label: "Discover", hint: "Who is involved and what they need" }),
    Object.freeze({ id: "define", label: "Define", hint: "Clear stories, rules and diagrams" }),
    Object.freeze({ id: "plan", label: "Plan", hint: "Order, map, schedule and staff the work" }),
    Object.freeze({ id: "deliver", label: "Deliver", hint: "Trace, release, review and measure" }),
  ]);

  // The 22 tools hosted in apps/, by stage, with the names in _data/tools.yml.
  // global is the tool's browser global; scripts are its own files as listed
  // in its index.html, in order, without app.js (the page itself).
  const TOOLS = Object.freeze([
    tool("stakeholder-map", "Stakeholder Map", "discover", "StakeholderMap", ["src/map.js", "src/samples.js", "src/storage.js"]),
    tool("persona", "Persona and Empathy Map", "discover", "Persona", ["src/persona.js", "src/samples.js"]),
    tool("interview-questions", "Interview Question Builder", "discover", "Interview", ["src/questions.js", "src/interview.js", "src/samples.js"]),
    tool("notes-to-stories", "Notes to Stories", "discover", "NotesToStories", ["src/notes.js", "src/samples.js", "src/storage.js"]),
    tool("story-checker", "Story Checker", "define", "StoryChecker", ["src/rules.js", "src/parse.js", "src/check.js", "src/exchange.js", "src/report.js", "src/samples.js", "src/state.js"]),
    tool("story-splitter", "Story Splitter", "define", "Splitter", ["src/splitter.js", "src/samples.js"]),
    tool("acceptance-criteria-generator", "Acceptance Criteria Generator", "define", "AcGen", ["src/criteria.js", "src/samples.js", "src/storage.js"]),
    tool("decision-table-builder", "Decision Table Builder", "define", "DecisionTable", ["src/table.js", "src/samples.js", "src/storage.js"]),
    tool("text-diagram", "Text to Diagram", "define", "TextDiagram", ["src/parse.js", "src/layout.js", "src/render.js", "src/share.js", "src/samples.js", "src/storage.js"]),
    tool("story-map", "User Story Map", "plan", "StoryMap", ["src/storymap.js", "src/samples.js"]),
    tool("prioritization", "Prioritization Calculator", "plan", "Prio", ["src/prioritize.js", "src/samples.js"]),
    tool("roadmap", "Now, Next, Later Roadmap", "plan", "Roadmap", ["src/roadmap.js", "src/samples.js"]),
    tool("sprint-capacity", "Sprint Capacity Planner", "plan", "Capacity", ["src/capacity.js", "src/samples.js"]),
    tool("gantt-chart", "Gantt Chart Maker", "plan", "Gantt", ["src/gantt.js", "src/samples.js"]),
    tool("raci-chart", "RACI Chart Maker", "plan", "Raci", ["src/raci.js", "src/samples.js"]),
    tool("risk-register", "Risk Register", "plan", "Risk", ["src/risk.js", "src/samples.js"]),
    tool("traceability-matrix", "Traceability Matrix", "deliver", "Trace", ["src/trace.js", "src/samples.js", "src/storage.js"]),
    tool("release-notes", "Release Notes Formatter", "deliver", "Notes", ["src/notes.js", "src/samples.js"]),
    tool("compare-exports", "Compare Two Exports", "deliver", "CompareExports", ["src/csv.js", "src/compare.js", "src/samples.js", "src/state.js"]),
    tool("backlog-wait", "Backlog Wait Calculator", "deliver", "BacklogWait", ["src/queue.js", "src/explain.js", "src/state.js", "src/samples.js"]),
    tool("usage-review-sorter", "Usage Review Sorter", "deliver", "UsageReviewSorter", ["src/rules.js", "src/sorter.js", "src/samples.js", "src/store.js"]),
    tool("ai-accuracy-explainer", "AI Accuracy Explainer", "deliver", "AccuracyExplainer", ["src/metrics.js", "src/samples.js", "src/share.js", "src/state.js"]),
  ]);
  const TOOL_BY_ID = new Map(TOOLS.map((t) => [t.id, t]));

  function tool(id, name, stage, global, scripts) {
    return Object.freeze({ id, name, stage, global, scripts: Object.freeze(scripts.slice()) });
  }

  function toolById(id) {
    return (typeof id === "string" && TOOL_BY_ID.get(id)) || null;
  }

  // ---------------------------------------------------------------------------
  // Keys and the index

  function dataKey(toolId, projectId) {
    const base = `${PREFIX}${toolId}.v1`;
    return !projectId || projectId === DEFAULT_ID ? base : `${base}.${projectId}`;
  }

  // Reads the index and repairs it: a missing or garbled index becomes a
  // fresh one with "My work", projects with bad ids are left out, and work
  // saved under a project the index doesn't list comes back as a
  // "Recovered project". The repaired index is written back when it
  // changed, so the "My work" uid stays the same from then on.
  function readIndex(storage, now) {
    const raw = get(storage, INDEX_KEY);
    let parsed = null;
    if (raw !== null) {
      try {
        parsed = JSON.parse(raw);
      } catch (e) {
        parsed = null;
      }
    }
    const index = repairIndex(parsed, now);
    recoverOrphans(storage, index);
    const text = JSON.stringify(index);
    if (text !== raw) {
      try {
        storage.setItem(INDEX_KEY, text);
      } catch (e) {
        // Blocked or full: the repaired index still works for this page.
      }
    }
    return index;
  }

  function writeIndex(storage, index) {
    const clean = repairIndex(index);
    put(storage, INDEX_KEY, JSON.stringify(clean));
    return clean;
  }

  function repairIndex(value, now) {
    const src = isObject(value) && value.v === 1 ? value : {};
    const projects = [];
    const ids = new Set();
    const uids = new Set();
    for (const p of Array.isArray(src.projects) ? src.projects : []) {
      if (!isObject(p)) continue;
      const id = p.id === DEFAULT_ID ? DEFAULT_ID : typeof p.id === "string" && ID_RE.test(p.id) ? p.id : "";
      if (!id || ids.has(id)) continue;
      let uid = typeof p.uid === "string" && ID_RE.test(p.uid) ? p.uid : id === DEFAULT_ID ? "" : id;
      if (!uid || uids.has(uid)) uid = id !== DEFAULT_ID && !uids.has(id) ? id : newId(new Set([...ids, ...uids]));
      const name = line(p.name, LIMITS.name) || (id === DEFAULT_ID ? DEFAULT_NAME : "Untitled project");
      projects.push({ id, uid, name, created: cleanDate(p.created) });
      ids.add(id);
      uids.add(uid);
    }
    let def = projects.findIndex((p) => p.id === DEFAULT_ID);
    if (def < 0) {
      projects.unshift({ id: DEFAULT_ID, uid: newId(new Set([...ids, ...uids])), name: DEFAULT_NAME, created: iso(now) });
    } else if (def > 0) {
      projects.unshift(projects.splice(def, 1)[0]);
    }
    const known = new Set(projects.map((p) => p.id));
    return {
      v: 1,
      active: typeof src.active === "string" && known.has(src.active) ? src.active : DEFAULT_ID,
      author: line(src.author, LIMITS.author),
      backupAt: cleanDate(src.backupAt),
      projects,
    };
  }

  // Work (or a backup, or comments) saved under a project id the index
  // doesn't know: put the project back so the work can be found.
  function recoverOrphans(storage, index) {
    const known = new Set(index.projects.map((p) => p.id));
    const found = new Set();
    for (const k of keys(storage)) {
      const m = ORPHAN_RE.exec(k);
      if (!m || !TOOL_BY_ID.has(m[1]) || known.has(m[2]) || found.has(m[2]) || m[3] === ".meta") continue;
      const v = get(storage, k);
      if (v !== null && v.trim() !== "") found.add(m[2]);
    }
    for (const id of [...found].sort()) {
      const used = usedIds(index);
      index.projects.push({ id, uid: used.has(id) ? newId(used) : id, name: uniqueName(index, "Recovered project"), created: null });
    }
  }

  function findProject(index, id) {
    return (index && Array.isArray(index.projects) && index.projects.find((p) => p.id === id)) || null;
  }

  function usedIds(index) {
    const used = new Set();
    for (const p of index.projects) {
      used.add(p.id);
      used.add(p.uid);
    }
    return used;
  }

  function uniqueName(index, name, exceptId) {
    const taken = new Set(index.projects.filter((p) => p.id !== exceptId).map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) {
      const suffix = ` (${n})`;
      const candidate = name.slice(0, LIMITS.name - suffix.length).trimEnd() + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  // Adds a project to the index (not saved). It gets `uid` as its id and uid
  // when that's free, otherwise a new one.
  function addProject(index, name, uid, now) {
    const used = usedIds(index);
    const id = typeof uid === "string" && ID_RE.test(uid) && !used.has(uid) ? uid : newId(used);
    const project = { id, uid: id, name: uniqueName(index, line(name, LIMITS.name) || "Untitled project"), created: iso(now) };
    index.projects.push(project);
    return project;
  }

  // ---------------------------------------------------------------------------
  // Projects

  function createProject(storage, name, now) {
    const clean = line(name, LIMITS.name);
    if (!clean) throw new Error(MESSAGES.noName);
    const index = readIndex(storage, now);
    const project = addProject(index, clean, null, now);
    put(storage, INDEX_KEY, JSON.stringify(index));
    return { ...project };
  }

  function renameProject(storage, id, name) {
    const clean = line(name, LIMITS.name);
    if (!clean) throw new Error(MESSAGES.noName);
    const index = readIndex(storage);
    const project = findProject(index, id);
    if (!project) throw new Error(MESSAGES.noProject);
    project.name = uniqueName(index, clean, id);
    put(storage, INDEX_KEY, JSON.stringify(index));
    return { ...project };
  }

  // Removes the project's work, backups, notes and comments in every tool,
  // then the project. Returns how many keys were removed. "My work" can only
  // be cleared.
  function deleteProject(storage, id) {
    const index = readIndex(storage);
    if (id === DEFAULT_ID) {
      throw new Error(`“${(findProject(index, DEFAULT_ID) || {}).name || DEFAULT_NAME}” can't be deleted. You can clear it instead.`);
    }
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error(MESSAGES.noProject);
    const removed = removeProjectKeys(storage, id);
    index.projects = index.projects.filter((p) => p.id !== id);
    if (index.active === id) index.active = DEFAULT_ID;
    put(storage, INDEX_KEY, JSON.stringify(index));
    return removed;
  }

  // Removes the project's work, backups, notes and comments in every tool and
  // keeps the project. Returns how many keys were removed.
  function clearProject(storage, id) {
    if (id !== DEFAULT_ID && (typeof id !== "string" || !ID_RE.test(id))) throw new Error(MESSAGES.noProject);
    return removeProjectKeys(storage, id);
  }

  function removeProjectKeys(storage, id) {
    let removed = 0;
    for (const t of TOOLS) {
      for (const suffix of SUFFIXES) {
        const k = dataKey(t.id, id) + suffix;
        if (get(storage, k) !== null && drop(storage, k)) removed++;
      }
    }
    return removed;
  }

  function setActive(storage, id) {
    const index = readIndex(storage);
    if (!findProject(index, id)) return false;
    if (index.active !== id) {
      index.active = id;
      put(storage, INDEX_KEY, JSON.stringify(index));
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // A tool's work in a project

  function toolState(storage, toolId, id) {
    const base = dataKey(toolId, id);
    const raw = get(storage, base);
    let bytes = 0;
    for (const suffix of SUFFIXES) {
      const v = get(storage, base + suffix);
      if (v !== null) bytes += 2 * (base.length + suffix.length + v.length);
    }
    return {
      hasWork: raw !== null && raw.trim() !== "",
      bytes,
      meta: readMeta(storage, toolId, id),
      comments: comments(storage, toolId, id),
    };
  }

  // Everything the workspace page shows for one project; null when there's
  // no such project. tools has all 22, in TOOLS order.
  function projectSummary(storage, id) {
    const index = readIndex(storage);
    const project = findProject(index, id);
    if (!project) return null;
    let bytes = 0;
    let updated = null;
    let withWork = 0;
    let openComments = 0;
    const tools = TOOLS.map((t) => {
      const s = toolState(storage, t.id, project.id);
      const open = s.comments.filter((c) => !c.resolved).length;
      bytes += s.bytes;
      openComments += open;
      if (s.hasWork) {
        withWork++;
        if (s.meta && s.meta.updated && (!updated || s.meta.updated > updated)) updated = s.meta.updated;
      }
      return {
        id: t.id,
        name: t.name,
        stage: t.stage,
        hasWork: s.hasWork,
        bytes: s.bytes,
        meta: s.meta,
        comments: s.comments.length,
        openComments: open,
      };
    });
    return { project: { ...project }, active: index.active === project.id, updated, bytes, withWork, openComments, tools };
  }

  function readMeta(storage, toolId, id) {
    return normalizeMeta(readJson(storage, `${dataKey(toolId, id)}.meta`));
  }

  function normalizeMeta(value) {
    if (!isObject(value)) return null;
    const from = [];
    for (const f of Array.isArray(value.from) ? value.from : []) {
      if (!isObject(f) || !TOOL_BY_ID.has(f.tool)) continue;
      const at = cleanDate(f.at);
      if (at) from.push({ tool: f.tool, at });
    }
    return {
      updated: cleanDate(value.updated),
      title: line(value.title, LIMITS.title),
      summary: line(value.summary, LIMITS.summary),
      from: from.slice(-LIMITS.from),
    };
  }

  // Called after the tool saves: when, the work's own name and a short
  // summary. Where the work came from is kept.
  function recordSaved(storage, toolId, id, info, now) {
    if (!TOOL_BY_ID.has(toolId)) return null;
    const old = readMeta(storage, toolId, id);
    const i = isObject(info) ? info : {};
    const meta = {
      updated: iso(now),
      title: line(i.title, LIMITS.title),
      summary: line(i.summary, LIMITS.summary),
      from: old ? old.from : [],
    };
    put(storage, `${dataKey(toolId, id)}.meta`, JSON.stringify(meta));
    return meta;
  }

  // A hand-off from fromTool arrived: remember the last five.
  function recordArrival(storage, toolId, id, fromTool, now) {
    if (!TOOL_BY_ID.has(toolId) || !TOOL_BY_ID.has(fromTool)) return null;
    const meta = readMeta(storage, toolId, id) || { updated: null, title: "", summary: "", from: [] };
    meta.from = meta.from.concat({ tool: fromTool, at: iso(now) }).slice(-LIMITS.from);
    put(storage, `${dataKey(toolId, id)}.meta`, JSON.stringify(meta));
    return meta;
  }

  // ---------------------------------------------------------------------------
  // Comments

  function normalizeComment(c) {
    if (!isObject(c)) return null;
    const id = typeof c.id === "string" && COMMENT_ID_RE.test(c.id) ? c.id : "";
    const text = body(c.text, LIMITS.text);
    if (!id || !text) return null;
    let about = null;
    if (isObject(c.about)) {
      const aboutId = line(c.about.id, LIMITS.itemId);
      const label = line(c.about.label, LIMITS.label);
      if (aboutId || label) about = { id: aboutId, label };
    }
    return {
      id,
      about,
      text,
      author: line(c.author, LIMITS.author),
      at: cleanDate(c.at),
      resolved: c.resolved === true,
      resolvedAt: cleanDate(c.resolvedAt),
    };
  }

  function normalizeComments(list) {
    const out = [];
    const seen = new Set();
    for (const c of Array.isArray(list) ? list : []) {
      const clean = normalizeComment(c);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      out.push(clean);
    }
    return out.slice(-LIMITS.comments);
  }

  function comments(storage, toolId, id) {
    return normalizeComments(readJson(storage, `${dataKey(toolId, id)}.comments`));
  }

  function writeComments(storage, toolId, id, list) {
    const k = `${dataKey(toolId, id)}.comments`;
    if (!list.length) drop(storage, k);
    else put(storage, k, JSON.stringify(list));
  }

  function addComment(storage, toolId, id, fields, now) {
    if (!TOOL_BY_ID.has(toolId)) throw new Error("Comments can only be added to a tool.");
    const f = isObject(fields) ? fields : {};
    const text = body(f.text, LIMITS.text);
    if (!text) throw new Error("Write a comment first.");
    const list = comments(storage, toolId, id);
    if (list.length >= LIMITS.comments) {
      throw new Error(`There are ${LIMITS.comments} comments here, the most that's kept. Delete some resolved ones first.`);
    }
    const ids = new Set(list.map((c) => c.id));
    let commentId;
    do commentId = `c-${randomChars(10)}`;
    while (ids.has(commentId));
    const comment = normalizeComment({ id: commentId, about: f.about, text, author: f.author, at: iso(now), resolved: false, resolvedAt: null });
    list.push(comment);
    writeComments(storage, toolId, id, list);
    return comment;
  }

  // resolvedAt is when the comment was last resolved or reopened, so a
  // merge can tell which change came last.
  function setResolved(storage, toolId, id, commentId, resolved, now) {
    const list = comments(storage, toolId, id);
    const comment = list.find((c) => c.id === commentId);
    if (!comment) return null;
    const want = Boolean(resolved);
    if (comment.resolved !== want) {
      comment.resolved = want;
      comment.resolvedAt = iso(now);
      writeComments(storage, toolId, id, list);
    }
    return comment;
  }

  function deleteComment(storage, toolId, id, commentId) {
    const list = comments(storage, toolId, id);
    const next = list.filter((c) => c.id !== commentId);
    if (next.length === list.length) return false;
    writeComments(storage, toolId, id, next);
    return true;
  }

  // Adds comments it doesn't have (by comment id) and takes a resolved or
  // reopened state that is newer than its own. Returns { added, updated }.
  function mergeList(storage, toolId, id, incoming) {
    const list = comments(storage, toolId, id);
    const byId = new Map(list.map((c) => [c.id, c]));
    let added = 0;
    let updated = 0;
    for (const c of normalizeComments(incoming)) {
      const mine = byId.get(c.id);
      if (!mine) {
        list.push(c);
        byId.set(c.id, c);
        added++;
      } else if (c.resolved !== mine.resolved && c.resolvedAt && (!mine.resolvedAt || c.resolvedAt > mine.resolvedAt)) {
        mine.resolved = c.resolved;
        mine.resolvedAt = c.resolvedAt;
        updated++;
      }
    }
    if (added || updated) writeComments(storage, toolId, id, list.slice(-LIMITS.comments));
    return { added, updated };
  }

  function mergeComments(storage, commentsFile, now) {
    const file = cleanCommentsFile(commentsFile);
    const index = readIndex(storage, now);
    const project = file.project.uid ? index.projects.find((p) => p.uid === file.project.uid) : null;
    if (!project) {
      throw new Error(`These comments are for “${file.project.name || "a project"}”, which isn't in this browser. Open the project file first, then the comments.`);
    }
    let added = 0;
    let updated = 0;
    for (const t of TOOLS) {
      if (!file.comments[t.id]) continue;
      const r = mergeList(storage, t.id, project.id, file.comments[t.id]);
      added += r.added;
      updated += r.updated;
    }
    return { project: { id: project.id, uid: project.uid, name: project.name }, added, updated };
  }

  // ---------------------------------------------------------------------------
  // Files

  function projectFileFor(storage, project, now) {
    const tools = {};
    for (const t of TOOLS) {
      const raw = get(storage, dataKey(t.id, project.id));
      let data = null;
      if (raw !== null && raw.trim() !== "") {
        try {
          const v = JSON.parse(raw);
          if (v && typeof v === "object") data = v;
        } catch (e) {
          data = null;
        }
      }
      const list = comments(storage, t.id, project.id);
      if (data === null && !list.length) continue;
      tools[t.id] = { data, meta: readMeta(storage, t.id, project.id), comments: list };
    }
    return { format: "avinashba-project", v: 1, exported: iso(now), project: { uid: project.uid, name: project.name }, tools };
  }

  function toProjectFile(storage, id, now) {
    const project = findProject(readIndex(storage, now), id);
    if (!project) throw new Error(MESSAGES.noProject);
    return projectFileFor(storage, project, now);
  }

  // Every project in one file. Also notes the time in the index (backupAt),
  // for "last full download" on the workspace page.
  function toWorkspaceFile(storage, now) {
    const index = readIndex(storage, now);
    const exported = iso(now);
    const file = { format: "avinashba-workspace", v: 1, exported, projects: index.projects.map((p) => projectFileFor(storage, p, now)) };
    index.backupAt = exported;
    try {
      storage.setItem(INDEX_KEY, JSON.stringify(index));
    } catch (e) {
      // The file is still good; only the date isn't kept.
    }
    return file;
  }

  function toCommentsFile(storage, id, now) {
    const index = readIndex(storage, now);
    const project = findProject(index, id);
    if (!project) throw new Error(MESSAGES.noProject);
    const all = {};
    for (const t of TOOLS) {
      const list = comments(storage, t.id, project.id);
      if (list.length) all[t.id] = list;
    }
    return { format: "avinashba-comments", v: 1, exported: iso(now), project: { uid: project.uid, name: project.name }, author: index.author, comments: all };
  }

  // Reads a downloaded file. Returns { kind, value } with a clean value
  // (known tools only, text capped, unknown fields left out), or throws an
  // Error with a plain message.
  function parseFile(text) {
    if (typeof text !== "string") throw new Error(MESSAGES.notOurs);
    if (text.length > LIMITS.file) throw new Error(MESSAGES.tooBig);
    let value;
    try {
      value = JSON.parse(text.replace(/^﻿/, ""));
    } catch (e) {
      throw new Error(MESSAGES.notOurs);
    }
    if (!isObject(value)) throw new Error(MESSAGES.notOurs);
    let kind = "";
    if (value.format === "avinashba-project") kind = "project";
    else if (value.format === "avinashba-workspace") kind = "workspace";
    else if (value.format === "avinashba-comments") kind = "comments";
    else throw new Error(MESSAGES.notOurs);
    if (value.v !== 1) throw new Error(typeof value.v === "number" && value.v > 1 ? MESSAGES.newer : MESSAGES.notOurs);
    if (kind === "project") return { kind, value: cleanProjectFile(value) };
    if (kind === "comments") return { kind, value: cleanCommentsFile(value) };
    if (!Array.isArray(value.projects)) throw new Error(MESSAGES.damaged);
    if (!value.projects.length) throw new Error("That file has no projects in it.");
    return {
      kind,
      value: { format: "avinashba-workspace", v: 1, exported: cleanDate(value.exported), projects: value.projects.map(cleanProjectFile) },
    };
  }

  function cleanProjectFile(value) {
    if (!isObject(value) || !isObject(value.project) || !isObject(value.tools)) throw new Error(MESSAGES.damaged);
    const tools = {};
    for (const id of Object.keys(value.tools)) {
      if (!TOOL_BY_ID.has(id)) throw new Error(unknownTool(id));
      const entry = value.tools[id];
      if (!isObject(entry)) throw new Error(MESSAGES.damaged);
      const data = entry.data === undefined || entry.data === null ? null : entry.data;
      if (data !== null && typeof data !== "object") throw new Error(MESSAGES.damaged);
      if (entry.meta !== undefined && entry.meta !== null && !isObject(entry.meta)) throw new Error(MESSAGES.damaged);
      if (entry.comments !== undefined && entry.comments !== null && !Array.isArray(entry.comments)) throw new Error(MESSAGES.damaged);
      tools[id] = { data, meta: normalizeMeta(entry.meta), comments: normalizeComments(entry.comments) };
    }
    return {
      format: "avinashba-project",
      v: 1,
      exported: cleanDate(value.exported),
      project: { uid: cleanUid(value.project.uid), name: line(value.project.name, LIMITS.name) },
      tools,
    };
  }

  function cleanCommentsFile(value) {
    if (!isObject(value) || !isObject(value.project) || !isObject(value.comments)) throw new Error(MESSAGES.damaged);
    const all = {};
    for (const id of Object.keys(value.comments)) {
      if (!TOOL_BY_ID.has(id)) throw new Error(unknownTool(id));
      if (!Array.isArray(value.comments[id])) throw new Error(MESSAGES.damaged);
      const list = normalizeComments(value.comments[id]);
      if (list.length) all[id] = list;
    }
    return {
      format: "avinashba-comments",
      v: 1,
      exported: cleanDate(value.exported),
      project: { uid: cleanUid(value.project.uid), name: line(value.project.name, LIMITS.name) },
      author: line(value.author, LIMITS.author),
      comments: all,
    };
  }

  function unknownTool(id) {
    return `That file is for a tool these pages don't have (“${line(id, 40)}”). It may be from a newer version: reload the page and try again.`;
  }

  // Brings a project file in. mode "new" adds it as a new project (with the
  // file's uid when that's free here); "update" replaces the work of the
  // project with the same uid, tool by tool, keeping each tool's old work as
  // its backup, and merges the comments. Returns { project, tools, backups }.
  function importProject(storage, projectFile, mode, now) {
    if (mode !== "new" && mode !== "update") throw new Error("Choose whether to add it as a new project or to update the one you have.");
    const file = cleanProjectFile(projectFile);
    const index = readIndex(storage, now);
    let project;
    if (mode === "update") {
      project = file.project.uid ? index.projects.find((p) => p.uid === file.project.uid) : null;
      if (!project) throw new Error(`There's no “${file.project.name || "project"}” in this browser to update. Add it as a new project instead.`);
    } else {
      project = addProject(index, file.project.name || "Opened project", file.project.uid, now);
      put(storage, INDEX_KEY, JSON.stringify(index));
    }
    const written = [];
    const backups = [];
    for (const t of TOOLS) {
      const entry = file.tools[t.id];
      if (!entry) continue;
      const base = dataKey(t.id, project.id);
      if (entry.data !== null) {
        const json = stringify(entry.data);
        const old = get(storage, base);
        if (mode === "update" && old !== null && old.trim() !== "" && old !== json) {
          put(storage, `${base}.backup`, old);
          backups.push(t.id);
        }
        put(storage, base, json);
        written.push(t.id);
      }
      if (entry.meta) {
        const mine = readMeta(storage, t.id, project.id);
        const from = mode === "update" && mine ? mine.from.concat(entry.meta.from).slice(-LIMITS.from) : entry.meta.from;
        put(storage, `${base}.meta`, JSON.stringify({ ...entry.meta, from }));
      }
      if (entry.comments.length) {
        if (mode === "update") mergeList(storage, t.id, project.id, entry.comments);
        else writeComments(storage, t.id, project.id, entry.comments);
      }
    }
    return { project: { id: project.id, uid: project.uid, name: project.name }, tools: written, backups };
  }

  // How much of this browser's storage the tools use. Browsers count about
  // two bytes a character.
  function usage(storage) {
    let bytes = 0;
    let count = 0;
    for (const k of keys(storage)) {
      if (!k.startsWith(PREFIX)) continue;
      const v = get(storage, k);
      count++;
      bytes += 2 * (k.length + (v === null ? 0 : v.length));
    }
    return { bytes, keys: count };
  }

  // ---------------------------------------------------------------------------
  // Share links: "z." + base64url(deflate-raw(JSON)) where the browser can
  // compress, otherwise "j." + base64url(UTF-8 JSON).

  async function encodeShare(object) {
    let json;
    try {
      json = JSON.stringify(object);
    } catch (e) {
      json = undefined;
    }
    if (typeof json !== "string") throw new Error("This work couldn't be put in a link.");
    const bytes = new TextEncoder().encode(json);
    const CS = typeof CompressionStream === "function" ? CompressionStream : null;
    if (CS) {
      try {
        return `z.${toBase64Url(await pump(new CS("deflate-raw"), bytes, Infinity))}`;
      } catch (e) {
        // No deflate-raw here: send it uncompressed.
      }
    }
    return `j.${toBase64Url(bytes)}`;
  }

  async function decodeShare(code) {
    if (typeof code !== "string") throw new Error(MESSAGES.badLink);
    let s = code.trim();
    if (s.includes("%")) {
      try {
        s = decodeURIComponent(s);
      } catch (e) {
        throw new Error(MESSAGES.badLink);
      }
    }
    if (s.length > LIMITS.link + 2) throw new Error(MESSAGES.bigLink);
    const kind = s.slice(0, 2);
    if (kind !== "z." && kind !== "j.") throw new Error(MESSAGES.badLink);
    // Chat apps sometimes stick a full stop or a bracket on the end.
    const rest = s.slice(2).replace(/[^A-Za-z0-9_-]+$/, "");
    if (!rest || /[^A-Za-z0-9_-]/.test(rest)) throw new Error(MESSAGES.badLink);
    const bytes = fromBase64Url(rest);
    let out;
    if (kind === "z.") {
      const DS = typeof DecompressionStream === "function" ? DecompressionStream : null;
      let stream = null;
      try {
        stream = DS ? new DS("deflate-raw") : null;
      } catch (e) {
        stream = null;
      }
      if (!stream) throw new Error(MESSAGES.oldBrowser);
      try {
        out = await pump(stream, bytes, LIMITS.share);
      } catch (e) {
        throw new Error(e && e.message === MESSAGES.bigLink ? MESSAGES.bigLink : MESSAGES.badLink);
      }
    } else {
      if (bytes.length > LIMITS.share) throw new Error(MESSAGES.bigLink);
      out = bytes;
    }
    let value;
    try {
      value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(out));
    } catch (e) {
      throw new Error(MESSAGES.badLink);
    }
    if (!isObject(value)) throw new Error(MESSAGES.badLink);
    return value;
  }

  // What a share link carries.
  function makeShare(fields, now) {
    const f = isObject(fields) ? fields : {};
    const p = isObject(f.project) ? f.project : {};
    return {
      format: "avinashba-share",
      v: 1,
      tool: String(f.tool || ""),
      title: line(f.title, LIMITS.title),
      summary: line(f.summary, LIMITS.summary),
      project: { uid: cleanUid(p.uid), name: line(p.name, LIMITS.name) },
      author: line(f.author, LIMITS.author),
      at: iso(now),
      data: f.data === undefined ? null : f.data,
    };
  }

  // Checks what came out of a link: null unless it's a share for a known
  // tool with work in it.
  function readShare(value) {
    if (!isObject(value) || value.format !== "avinashba-share" || value.v !== 1) return null;
    if (!TOOL_BY_ID.has(value.tool) || !value.data || typeof value.data !== "object") return null;
    const p = isObject(value.project) ? value.project : {};
    return {
      tool: value.tool,
      data: value.data,
      title: line(value.title, LIMITS.title),
      summary: line(value.summary, LIMITS.summary),
      project: { uid: cleanUid(p.uid), name: line(p.name, LIMITS.name) },
      author: line(value.author, LIMITS.author),
      at: cleanDate(value.at),
    };
  }

  // Runs bytes through a compression stream, stopping once the output passes
  // max bytes.
  async function pump(transform, bytes, max) {
    const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        reader.cancel().catch(() => {});
        throw new Error(MESSAGES.bigLink);
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.byteLength;
    }
    return out;
  }

  function toBase64Url(bytes) {
    const parts = [];
    const n = bytes.length;
    for (let i = 0; i < n; i += 3) {
      const v = (bytes[i] << 16) | ((i + 1 < n ? bytes[i + 1] : 0) << 8) | (i + 2 < n ? bytes[i + 2] : 0);
      parts.push(B64[(v >> 18) & 63] + B64[(v >> 12) & 63] + (i + 1 < n ? B64[(v >> 6) & 63] : "") + (i + 2 < n ? B64[v & 63] : ""));
    }
    return parts.join("");
  }

  const B64_LOOKUP = (() => {
    const t = new Int16Array(128).fill(-1);
    for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
    return t;
  })();

  function fromBase64Url(s) {
    if (s.length % 4 === 1) throw new Error(MESSAGES.badLink);
    const out = new Uint8Array(Math.floor((s.length * 3) / 4));
    let o = 0;
    let buffer = 0;
    let bits = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      const v = c < 128 ? B64_LOOKUP[c] : -1;
      if (v < 0) throw new Error(MESSAGES.badLink);
      buffer = ((buffer << 6) | v) & 0xffff;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[o++] = (buffer >> bits) & 255;
      }
    }
    return out.subarray(0, o);
  }

  // ---------------------------------------------------------------------------
  // Small helpers

  function isObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // One line of text: control characters and runs of spaces become one
  // space, trimmed and capped.
  function line(v, max) {
    if (typeof v !== "string" && typeof v !== "number") return "";
    return String(v).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, max).trim();
  }

  // Text with line breaks kept.
  function body(v, max) {
    if (typeof v !== "string") return "";
    return v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max).trim();
  }

  function cleanUid(v) {
    return typeof v === "string" && ID_RE.test(v) ? v : "";
  }

  function cleanDate(v) {
    if (typeof v !== "string" || v.length > 40) return null;
    const t = Date.parse(v);
    return isNaN(t) ? null : new Date(t).toISOString();
  }

  function iso(now) {
    const t = now instanceof Date ? now.getTime() : typeof now === "number" && isFinite(now) ? now : typeof now === "string" ? Date.parse(now) : NaN;
    return new Date(isNaN(t) ? Date.now() : t).toISOString();
  }

  function randomChars(n) {
    const c = typeof crypto !== "undefined" && crypto && typeof crypto.getRandomValues === "function" ? crypto : null;
    const values = new Uint32Array(n);
    if (c) c.getRandomValues(values);
    else for (let i = 0; i < n; i++) values[i] = Math.floor(Math.random() * 0x100000000);
    let out = "";
    for (let i = 0; i < n; i++) out += ALPHABET[values[i] % 36];
    return out;
  }

  function newId(used) {
    let id;
    do id = `p-${randomChars(8)}`;
    while (used.has(id));
    return id;
  }

  function get(storage, k) {
    try {
      const v = storage.getItem(k);
      return typeof v === "string" ? v : null;
    } catch (e) {
      return null;
    }
  }

  function put(storage, k, v) {
    try {
      storage.setItem(k, v);
    } catch (e) {
      throw new Error(MESSAGES.full);
    }
  }

  function drop(storage, k) {
    try {
      storage.removeItem(k);
      return true;
    } catch (e) {
      return false;
    }
  }

  function readJson(storage, k) {
    const raw = get(storage, k);
    if (raw === null) return undefined;
    try {
      return JSON.parse(raw);
    } catch (e) {
      return undefined;
    }
  }

  function stringify(v) {
    try {
      return JSON.stringify(v);
    } catch (e) {
      throw new Error(MESSAGES.damaged);
    }
  }

  function keys(storage) {
    const out = [];
    try {
      const n = storage.length;
      for (let i = 0; i < n; i++) {
        const k = storage.key(i);
        if (typeof k === "string") out.push(k);
      }
    } catch (e) {
      // Blocked storage has no keys.
    }
    return out;
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // "10 Dec", or "10 Dec 2025" outside this year. Same in every language
  // setting, like the rest of the tools' wording.
  function shortDate(value, withYear) {
    const t = Date.parse(value);
    if (isNaN(t)) return "";
    const d = new Date(t);
    const year = withYear || d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : "";
    return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
  }

  function slug(text) {
    return line(text, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  }

  function thousands(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  // ---------------------------------------------------------------------------
  // The page. Its project is fixed when this file loads, before the tool's
  // own scripts read their storage key.

  const win = typeof window !== "undefined" && window && window.document && window.location ? window : null;
  const page = {
    storage: null,
    id: DEFAULT_ID,
    name: DEFAULT_NAME,
    tool: "",
    options: {},
    bar: null,
    els: null,
    shared: null,
    notices: [],
    pendingMeta: new Map(),
    metaTimer: null,
    metaLast: 0,
    refreshTimer: null,
    projectsSig: "",
    shareMode: "",
    commentsMode: "",
    pickSwitch: "",
  };

  if (win) {
    try {
      startPage();
    } catch (e) {
      // The tool still works, in the project worked out so far.
    }
  }

  function startPage() {
    page.storage = openStorage();
    const s = page.storage;
    if (!s) return;
    let index = readIndex(s);
    page.id = index.active;
    const loc = win.location;
    const params = new URLSearchParams(loc.search);
    if (params.has("project")) {
      const want = params.get("project");
      params.delete("project");
      const query = params.toString();
      replaceAddress(loc.pathname + (query ? `?${query}` : "") + loc.hash);
      if (findProject(index, want)) {
        trySetActive(want);
        page.id = want;
      } else {
        notice(`That project isn't in this browser, so this page shows “${(findProject(index, page.id) || {}).name || DEFAULT_NAME}”.`);
      }
    }
    // A hand-off lands in the project it was sent from.
    index = readIndex(s);
    const pinned = handoffProject(index);
    if (pinned) {
      trySetActive(pinned);
      page.id = pinned;
    }
    page.name = (findProject(readIndex(s), page.id) || {}).name || DEFAULT_NAME;
    win.addEventListener("pagehide", () => {
      page.leaving = true;
      flushMeta();
    });
    win.document.addEventListener("visibilitychange", () => {
      if (win.document.visibilityState === "hidden") flushMeta();
    });
    // A share link pasted into the address bar of a page that's already open
    // only changes the hash: reload so the tool reads it from the start.
    win.addEventListener("hashchange", () => {
      if (!hasShare() || !page.tool) return;
      flushAll();
      win.location.reload();
    });
    win.addEventListener("storage", (e) => {
      if (!e || e.key === null || String(e.key).startsWith(PREFIX)) scheduleRefresh();
    });
  }

  function openStorage() {
    try {
      const s = win.localStorage;
      if (!s) return null;
      s.getItem(INDEX_KEY);
      return s;
    } catch (e) {
      return null;
    }
  }

  function trySetActive(id) {
    try {
      return setActive(page.storage, id);
    } catch (e) {
      return false;
    }
  }

  // The project a hand-off payload says it came from, when the address has
  // #from=<sender>, the payload is fresh, for this page and from that
  // sender, and the project is in this browser. The payload is left for
  // AvinashHandoff.receive.
  function handoffProject(index) {
    const hash = String(win.location.hash || "");
    if (!hash.startsWith(FROM_HASH)) return null;
    let from = "";
    try {
      from = decodeURIComponent(hash.slice(FROM_HASH.length));
    } catch (e) {
      return null;
    }
    const raw = get(page.storage, HANDOFF_KEY);
    if (!raw) return null;
    let p;
    try {
      p = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(p) || p.v !== 1 || !from || p.from !== from || typeof p.project !== "string") return null;
    const age = Date.now() - p.at;
    if (typeof p.at !== "number" || !isFinite(p.at) || age > HANDOFF_AGE || age < -60 * 1000) return null;
    const here = pageTool();
    if (here && p.to !== here) return null;
    return findProject(index, p.project) ? p.project : null;
  }

  // The tool this page is, from its folder in the address.
  function pageTool() {
    const parts = String(win.location.pathname || "").split("/");
    for (let i = parts.length - 1; i >= 0; i--) if (TOOL_BY_ID.has(parts[i])) return parts[i];
    return "";
  }

  function replaceAddress(url) {
    try {
      win.history.replaceState(null, "", url);
    } catch (e) {
      // The address keeps its extra part; nothing else depends on it.
    }
  }

  function key(toolId) {
    return dataKey(toolId, page.id);
  }

  function project() {
    if (!page.storage) return { id: page.id, uid: "", name: page.name };
    const p = findProject(readIndex(page.storage), page.id);
    if (p) page.name = p.name;
    return p ? { id: p.id, uid: p.uid, name: p.name } : { id: page.id, uid: "", name: page.name };
  }

  function storage() {
    return page.storage;
  }

  // Called after every save. The note (when, title, summary) is written at
  // most once a second, and always after the last call.
  function saved(toolId, info) {
    if (!win || !page.storage || !TOOL_BY_ID.has(toolId)) return;
    const i = isObject(info) ? info : {};
    page.pendingMeta.set(toolId, { title: i.title, summary: i.summary });
    // While the page is being left, a timer would never fire: write now.
    if (page.leaving || win.document.visibilityState === "hidden") {
      flushMeta();
      return;
    }
    if (!page.metaTimer) {
      const wait = page.metaLast + SAVE_GAP - Date.now();
      if (wait <= 0) flushMeta();
      else page.metaTimer = setTimeout(flushMeta, wait);
    }
    scheduleRefresh();
  }

  function flushMeta() {
    if (page.metaTimer) clearTimeout(page.metaTimer);
    page.metaTimer = null;
    if (!page.pendingMeta.size || !page.storage) return;
    const items = [...page.pendingMeta];
    page.pendingMeta.clear();
    page.metaLast = Date.now();
    for (const [toolId, info] of items) {
      try {
        recordSaved(page.storage, toolId, page.id, info);
      } catch (e) {
        // Storage is full: the work itself was saved by the tool, or not.
      }
    }
  }

  function noteArrival(fromTool, toTool) {
    if (!page.storage) return;
    try {
      recordArrival(page.storage, toTool, page.id, fromTool);
    } catch (e) {
      // Only the "Came from" line is lost.
    }
    scheduleRefresh();
  }

  function requestPersist() {
    try {
      const s = win && win.navigator && win.navigator.storage;
      if (s && typeof s.persist === "function") s.persist().catch(() => {});
    } catch (e) {
      // The browser decides; the work is saved either way.
    }
  }

  function hasShare() {
    return Boolean(win) && String(win.location.hash || "").startsWith(SHARE_HASH);
  }

  // Reads a #share= link for this tool and takes it out of the address.
  // Resolves null, and the bar says why, when the link is damaged or for
  // another tool.
  async function receiveShare(toolId) {
    if (!hasShare()) return null;
    const code = String(win.location.hash).slice(SHARE_HASH.length);
    replaceAddress(win.location.pathname + win.location.search);
    let value;
    try {
      value = await decodeShare(code);
    } catch (e) {
      notice(e && e.message ? e.message : MESSAGES.badLink);
      return null;
    }
    const s = readShare(value);
    if (!s) {
      notice(MESSAGES.badLink);
      return null;
    }
    if (s.tool !== toolId) {
      const other = TOOL_BY_ID.get(s.tool);
      const here = TOOL_BY_ID.get(toolId);
      notice(`This link is for ${other.name}, not ${here ? here.name : "this tool"}.`, { href: `${toolHref(s.tool)}${SHARE_HASH}${code}`, text: `Open it in ${other.name}` });
      return null;
    }
    page.shared = s;
    scheduleRefresh();
    return { data: s.data, title: s.title, project: { ...s.project }, author: s.author, at: s.at };
  }

  function toolHref(id) {
    return `../${id}/${win && win.location.protocol === "file:" ? "index.html" : ""}`;
  }

  // ---------------------------------------------------------------------------
  // The project bar

  function register(toolId, options) {
    if (!win || !TOOL_BY_ID.has(toolId)) return null;
    page.tool = toolId;
    page.options = isObject(options) ? options : {};
    if (!page.storage) return null;
    try {
      if (!page.bar) mount();
      else refresh();
    } catch (e) {
      return null;
    }
    return { refresh };
  }

  function call(name, ...args) {
    const f = page.options[name];
    if (typeof f !== "function") return undefined;
    try {
      return f(...args);
    } catch (e) {
      return undefined;
    }
  }

  function isSample() {
    return Boolean(call("isSample"));
  }

  function flushAll() {
    call("flush");
    flushMeta();
  }

  function toolName() {
    return TOOL_BY_ID.get(page.tool).name;
  }

  function h(tag, attrs, ...kids) {
    const el = win.document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "hidden") el.hidden = true;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const c of kids.flat()) {
      if (c === null || c === undefined || c === false || c === "") continue;
      el.append(c);
    }
    return el;
  }

  function button(text, attrs) {
    return h("button", { type: "button", class: "ws-btn", ...attrs }, text);
  }

  function mount() {
    const doc = win.document;
    let bar = doc.getElementById("ws-bar");
    if (!bar) {
      bar = h("div", { class: "ws-bar", id: "ws-bar" });
      const after = doc.querySelector(".phone-note") || doc.querySelector(".site-bar");
      if (after) after.after(bar);
      else doc.body.prepend(bar);
    }
    bar.replaceChildren();
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Project");
    page.bar = bar;
    const E = (page.els = {});

    E.select = h("select", { id: "ws-project", class: "ws-select", onchange: onPick });
    E.from = h("a", { id: "ws-from", class: "ws-from", hidden: true });
    E.shareButton = button("Share", { id: "ws-share-button", "aria-expanded": "false", "aria-controls": "ws-share", onclick: () => toggle("share") });
    E.commentsButton = button("Comments (0)", { id: "ws-comments-button", "aria-expanded": "false", "aria-controls": "ws-comments", onclick: () => toggle("comments") });
    E.home = h("a", { id: "ws-home", class: "ws-home", href: toolHref("workspace") }, "My workspace", h("span", { class: "ws-arrow", "aria-hidden": "true" }, "→"));
    const row = h("div", { class: "ws-bar__row" },
      h("span", { class: "ws-field" }, h("label", { for: "ws-project", class: "ws-label" }, "Project"), E.select),
      E.from,
      h("span", { class: "ws-actions" }, E.shareButton, E.commentsButton, E.home));

    // Switching asks first: choosing in a list shouldn't reload the page on
    // its own (keyboard users move through the list with the arrow keys).
    E.switchText = h("p", { id: "ws-switch-text" });
    E.switchGo = button("Switch", { id: "ws-switch-go", class: "ws-btn ws-primary", onclick: () => switchTo(page.pickSwitch) });
    E.switchBox = h("div", { id: "ws-switch", class: "ws-note", hidden: true },
      E.switchText, h("span", { class: "ws-note__actions" }, E.switchGo, button("Cancel", { id: "ws-switch-cancel", onclick: cancelSwitch })));

    E.newName = h("input", { type: "text", id: "ws-new-name", class: "ws-input", maxlength: LIMITS.name, autocomplete: "off" });
    E.newStatus = h("p", { id: "ws-new-status", class: "ws-status", role: "status" });
    E.newForm = h("form", { id: "ws-new", class: "ws-new", hidden: true, "aria-labelledby": "ws-new-title", onsubmit: onCreate },
      h("h2", { id: "ws-new-title", class: "ws-panel__title" }, "New project"),
      h("p", { id: "ws-new-hint", class: "ws-hint" }),
      h("div", { class: "ws-row" },
        h("label", { for: "ws-new-name", class: "ws-label" }, "Name"),
        E.newName,
        h("button", { type: "submit", class: "ws-btn ws-primary", id: "ws-new-create" }, "Create project"),
        button("Cancel", { id: "ws-new-cancel", onclick: closeNewForm })),
      E.newStatus);

    E.status = h("p", { id: "ws-status", class: "ws-status", role: "status" });
    E.notice = h("div", { id: "ws-notice", class: "ws-note ws-note--warn", hidden: true });
    E.tabNote = h("div", { id: "ws-tab-note", class: "ws-note", hidden: true });
    E.sharedNote = h("div", { id: "ws-shared-note", class: "ws-note", hidden: true });
    E.share = h("section", { id: "ws-share", class: "ws-panel", hidden: true, "aria-labelledby": "ws-share-title" });
    E.comments = h("section", { id: "ws-comments", class: "ws-panel", hidden: true, "aria-labelledby": "ws-comments-title" });

    bar.append(h("div", { class: "ws-bar__inner" }, row, E.switchBox, E.newForm, E.status, E.notice, E.tabNote, E.sharedNote, E.share, E.comments));
    bar.addEventListener("keydown", onKey);
    bar.hidden = false;

    // isSample() changes when the tool loads a sample or goes back to the
    // work, which it doesn't tell us about: look again after clicks and edits.
    for (const type of ["click", "change", "input"]) doc.addEventListener(type, scheduleRefresh, true);

    refresh();
    showNotices();
    showFlash();
  }

  function scheduleRefresh() {
    if (!page.bar || page.refreshTimer) return;
    page.refreshTimer = setTimeout(() => {
      page.refreshTimer = null;
      try {
        refresh();
      } catch (e) {
        // The bar keeps what it showed.
      }
    }, 120);
  }

  function refresh() {
    if (!page.bar || !page.storage) return;
    const index = readIndex(page.storage);
    const mine = findProject(index, page.id);
    if (mine) page.name = mine.name;
    renderProjects(index);
    renderFrom();
    renderCount();
    renderTabNote(index);
    renderSharedNote();
    const E = page.els;
    if (!E.share.hidden && shareMode() !== page.shareMode) renderShare();
    if (!E.comments.hidden && commentsMode() !== page.commentsMode) renderComments(true);
  }

  function say(el, text, tone) {
    el.textContent = "";
    el.className = `ws-status${tone ? ` ws-status--${tone}` : ""}`;
    // A moment later, so screen readers hear a status that was just added.
    setTimeout(() => {
      el.textContent = text;
    }, 30);
  }

  function notice(text, link) {
    page.notices.push({ text, link });
    if (page.bar) showNotices();
  }

  function showNotices() {
    const E = page.els;
    if (!page.notices.length) return;
    const n = page.notices[page.notices.length - 1];
    page.notices = [];
    E.notice.replaceChildren(
      h("p", { role: "status" }, n.text),
      h("span", { class: "ws-note__actions" },
        n.link ? h("a", { href: n.link.href, class: "ws-home" }, n.link.text) : null,
        button("Dismiss", { onclick: () => { E.notice.hidden = true; E.select.focus(); } })));
    E.notice.hidden = false;
  }

  // A message to show after the page reloads.
  function flash(text) {
    try {
      win.sessionStorage.setItem(FLASH_KEY, JSON.stringify({ text, path: win.location.pathname, at: Date.now() }));
    } catch (e) {
      // The reload happens anyway; the result shows on the page.
    }
  }

  function showFlash() {
    let f = null;
    try {
      f = JSON.parse(win.sessionStorage.getItem(FLASH_KEY) || "null");
      win.sessionStorage.removeItem(FLASH_KEY);
    } catch (e) {
      f = null;
    }
    if (isObject(f) && typeof f.text === "string" && f.path === win.location.pathname && Date.now() - f.at < 60 * 1000) {
      say(page.els.status, f.text.slice(0, 400), "ok");
    }
  }

  function reloadClean() {
    flushMeta();
    const url = win.location.pathname + win.location.search;
    try {
      win.location.replace(url);
    } catch (e) {
      win.location.reload();
    }
  }

  // --- Projects

  function renderProjects(index) {
    const E = page.els;
    const list = index.projects.slice();
    if (!findProject(index, page.id)) list.push({ id: page.id, name: page.name });
    const sig = JSON.stringify([list.map((p) => [p.id, p.name]), page.id]);
    if (sig !== page.projectsSig) {
      page.projectsSig = sig;
      E.select.replaceChildren(
        ...list.map((p) => h("option", { value: p.id }, p.name)),
        h("option", { value: NEW_OPTION }, "New project…"));
    }
    E.select.value = page.pickSwitch || page.id;
  }

  function onPick() {
    const E = page.els;
    const v = E.select.value;
    if (v === NEW_OPTION) {
      E.select.value = page.pickSwitch || page.id;
      openNewForm();
      return;
    }
    if (v === page.id) {
      cancelSwitch(true);
      return;
    }
    const target = findProject(readIndex(page.storage), v);
    if (!target) return;
    page.pickSwitch = v;
    E.switchText.textContent = `Switch this page to “${target.name}”? Nothing is lost: your work in “${page.name}” stays saved.`;
    E.switchGo.textContent = `Switch to “${target.name}”`;
    E.switchBox.hidden = false;
  }

  function cancelSwitch(keepFocus) {
    const E = page.els;
    page.pickSwitch = "";
    E.switchBox.hidden = true;
    E.select.value = page.id;
    if (keepFocus !== true) E.select.focus();
  }

  function switchTo(id) {
    const E = page.els;
    if (!id || id === page.id) return cancelSwitch();
    const target = findProject(readIndex(page.storage), id);
    if (!target) return cancelSwitch();
    flushAll();
    try {
      setActive(page.storage, id);
    } catch (e) {
      say(E.status, e.message, "warn");
      return;
    }
    say(E.status, `Opening “${target.name}”…`);
    flash(page.options.saves === false ? `Now in “${target.name}”. ${toolName()} doesn't keep what you load, so open the files again here.` : `Now in “${target.name}”. Your work in “${page.name}” is still saved there.`);
    reloadClean();
  }

  function openNewForm() {
    const E = page.els;
    cancelSwitch(true);
    E.newForm.querySelector("#ws-new-hint").textContent = `A new project starts empty in every tool. Your work in “${page.name}” stays saved.`;
    E.newStatus.textContent = "";
    E.newName.value = "";
    E.newForm.hidden = false;
    E.newName.focus();
  }

  function closeNewForm() {
    const E = page.els;
    E.newForm.hidden = true;
    E.select.focus();
  }

  function onCreate(e) {
    e.preventDefault();
    const E = page.els;
    let created;
    try {
      created = createProject(page.storage, E.newName.value);
    } catch (err) {
      say(E.newStatus, err.message, "warn");
      E.newName.focus();
      return;
    }
    requestPersist();
    flushAll();
    try {
      setActive(page.storage, created.id);
    } catch (err) {
      say(E.newStatus, err.message, "warn");
      return;
    }
    flash(page.options.saves === false ? `Created “${created.name}”. ${toolName()} doesn't keep what you load, so open the files again here.` : `Created “${created.name}”. Your work in “${page.name}” is still saved there.`);
    reloadClean();
  }

  function renderFrom() {
    const E = page.els;
    const meta = readMeta(page.storage, page.tool, page.id);
    const last = meta && meta.from.length ? meta.from[meta.from.length - 1] : null;
    if (!last) {
      E.from.hidden = true;
      return;
    }
    E.from.textContent = `Came from ${TOOL_BY_ID.get(last.tool).name} · ${shortDate(last.at)}`;
    E.from.href = `${toolHref(last.tool)}?project=${encodeURIComponent(page.id)}`;
    E.from.hidden = false;
  }

  function renderTabNote(index) {
    const E = page.els;
    const active = findProject(index, index.active);
    const gone = !findProject(index, page.id);
    if (index.active === page.id || !active) {
      E.tabNote.hidden = true;
      return;
    }
    const text = gone
      ? `“${page.name}” was deleted in another tab. Anything saved on this page now comes back as a recovered project.`
      : `You switched to “${active.name}” in another tab. This page is still on “${page.name}”.`;
    const sig = `${active.id}|${text}`;
    if (E.tabNote.dataset.sig !== sig) {
      E.tabNote.dataset.sig = sig;
      E.tabNote.replaceChildren(
        h("p", null, text),
        h("span", { class: "ws-note__actions" }, button(gone ? `Go to “${active.name}”` : "Switch here too", { id: "ws-tab-switch", onclick: () => { flushAll(); flash(`Now in “${active.name}”.`); reloadClean(); } })));
    }
    E.tabNote.hidden = false;
  }

  // --- Shared copy

  function renderSharedNote() {
    const E = page.els;
    // Hidden while the shared copy isn't on screen: it became the user's
    // work, they went back to their own work, or they picked a sample
    // (#sample= in the address). Undo back to the shared copy shows it again.
    if (page.shared && /^#sample=/.test(String(win.location.hash || ""))) page.shared = null;
    const s = page.shared;
    if (!s || !isSample()) {
      E.sharedNote.hidden = true;
      return;
    }
    if (!E.sharedNote.hidden && E.sharedNote.dataset.project === page.name) return;
    E.sharedNote.dataset.project = page.name;
    const what = s.title ? `“${s.title}”` : `a copy of ${toolName()}`;
    const who = s.author ? ` from ${s.author}` : "";
    const when = s.at ? `, ${shortDate(s.at)}` : "";
    E.sharedNote.replaceChildren(
      h("p", null, `Shared with you: ${what}${who}${when}. It isn't saved.`),
      h("span", { class: "ws-note__actions" },
        button("Save as a new project", { id: "ws-shared-new", class: "ws-btn ws-primary", onclick: saveSharedAsNew }),
        button(`Replace my ${toolName()} in “${page.name}”`, { id: "ws-shared-replace", onclick: askReplace })));
    E.sharedNote.hidden = false;
  }

  function saveSharedAsNew() {
    const E = page.els;
    const s = page.shared;
    if (!s) return;
    const index = readIndex(page.storage);
    const base = s.project.name || s.title || `Shared ${toolName()}`;
    const free = s.project.uid && !usedIds(index).has(s.project.uid);
    const name = free || / \(shared\)$/.test(base) ? base : `${line(base, LIMITS.name - 9)} (shared)`;
    let created;
    try {
      flushAll();
      created = addProject(index, name, free ? s.project.uid : null);
      index.active = created.id;
      put(page.storage, INDEX_KEY, JSON.stringify(index));
      put(page.storage, dataKey(page.tool, created.id), stringify(s.data));
      recordSaved(page.storage, page.tool, created.id, { title: s.title, summary: s.summary || "From a shared link" });
    } catch (e) {
      say(E.status, e.message, "warn");
      return;
    }
    requestPersist();
    flash(`Saved the shared copy as a new project, “${created.name}”.`);
    reloadClean();
  }

  function askReplace() {
    const E = page.els;
    const old = get(page.storage, key(page.tool));
    if (old === null || old.trim() === "") return replaceWithShared();
    E.sharedNote.querySelector(".ws-note__actions").replaceChildren(
      h("span", { class: "ws-confirm-text" }, `This replaces your ${toolName()} in “${page.name}”. Undo can't bring it back, but your current work is kept as a backup.`),
      button("Replace it", { id: "ws-shared-replace-yes", class: "ws-btn ws-primary", onclick: replaceWithShared }),
      button("Cancel", { id: "ws-shared-replace-no", onclick: () => { E.sharedNote.hidden = true; renderSharedNote(); E.sharedNote.querySelector("#ws-shared-replace").focus(); } }));
    E.sharedNote.querySelector("#ws-shared-replace-no").focus();
  }

  function replaceWithShared() {
    const E = page.els;
    const s = page.shared;
    if (!s) return;
    const k = key(page.tool);
    const old = get(page.storage, k);
    const had = old !== null && old.trim() !== "";
    try {
      flushAll();
      if (had) put(page.storage, `${k}.backup`, old);
      put(page.storage, k, stringify(s.data));
      recordSaved(page.storage, page.tool, page.id, { title: s.title, summary: s.summary || "From a shared link" });
    } catch (e) {
      say(E.status, e.message, "warn");
      return;
    }
    flash(had
      ? `Replaced your ${toolName()} in “${page.name}” with the shared copy. Undo isn't available for this, but your earlier work is kept as a backup.`
      : `Saved the shared copy as your ${toolName()} in “${page.name}”.`);
    reloadClean();
  }

  // --- Panels

  function toggle(which) {
    const E = page.els;
    const panel = which === "share" ? E.share : E.comments;
    const open = panel.hidden;
    closePanels();
    if (!open) return;
    if (which === "share") renderShare();
    else renderComments(false);
    panel.hidden = false;
    (which === "share" ? E.shareButton : E.commentsButton).setAttribute("aria-expanded", "true");
    const title = panel.querySelector(".ws-panel__title");
    if (title) title.focus();
  }

  function closePanels() {
    const E = page.els;
    E.share.hidden = true;
    E.comments.hidden = true;
    E.shareButton.setAttribute("aria-expanded", "false");
    E.commentsButton.setAttribute("aria-expanded", "false");
  }

  function onKey(e) {
    if (e.key !== "Escape") return;
    const E = page.els;
    if (!E.share.hidden && E.share.contains(e.target)) {
      closePanels();
      E.shareButton.focus();
    } else if (!E.comments.hidden && E.comments.contains(e.target)) {
      closePanels();
      E.commentsButton.focus();
    } else if (!E.newForm.hidden && E.newForm.contains(e.target)) {
      closeNewForm();
    } else if (!E.switchBox.hidden) {
      cancelSwitch();
    } else {
      return;
    }
    e.preventDefault();
  }

  function panelTitle(id, text) {
    return h("h2", { id, class: "ws-panel__title", tabindex: "-1" }, text);
  }

  // --- Share panel

  function shareMode() {
    if (isSample()) return "sample";
    const raw = get(page.storage, key(page.tool));
    return raw === null || raw.trim() === "" ? "empty" : `work:${raw}`;
  }

  function renderShare() {
    const E = page.els;
    flushAll();
    const mode = shareMode();
    page.shareMode = mode;
    const name = toolName();
    const status = h("p", { id: "ws-share-status", class: "ws-status", role: "status" });
    const parts = [panelTitle("ws-share-title", `Share your ${name}`)];
    if (page.options.saves === false) {
      parts.push(h("p", { id: "ws-share-reason", class: "ws-reason" },
        `${name} doesn't keep what you load, so there's no link to share. Comments still work, and the project file below carries them.`));
    } else if (mode === "sample") {
      parts.push(h("p", { id: "ws-share-reason", class: "ws-reason" },
        `Sharing is off while an example or a shared copy is on screen. Change it to make it your own work, or go back to your work, then share.`));
    } else if (mode === "empty") {
      parts.push(h("p", { id: "ws-share-reason", class: "ws-reason" },
        `There's nothing saved in ${name} in “${page.name}” yet, so there's nothing to share.`));
    } else {
      const field = h("input", { type: "text", id: "ws-share-link", class: "ws-input ws-link-field", readonly: true, value: "Making the link…", spellcheck: "false" });
      const copy = button("Copy link", { id: "ws-share-copy", disabled: true });
      const length = h("p", { id: "ws-share-length", class: "ws-hint" });
      const warn = h("p", { id: "ws-share-warn", class: "ws-reason", hidden: true });
      const linkRow = h("div", { class: "ws-row" }, field, copy);
      parts.push(
        h("p", { class: "ws-hint" }, `This link carries a copy of your ${name} work inside it. Anyone you give it to can open it and see everything in it, and it's stored wherever you paste it.`),
        h("label", { for: "ws-share-link", class: "ws-label" }, "Link"),
        linkRow, length, warn);
      copy.addEventListener("click", () => copyLink(field, status));
      field.addEventListener("focus", () => field.select());
      makeLink(mode).then((r) => {
        if (page.shareMode !== mode || E.share.hidden) return;
        if (r.error) {
          linkRow.hidden = true;
          length.hidden = true;
          warn.textContent = r.error;
          warn.hidden = false;
          return;
        }
        if (r.link.length > LIMITS.link) {
          linkRow.hidden = true;
          length.hidden = true;
          warn.textContent = `This work is too big to send as a link (${thousands(r.link.length)} characters). Send the project file instead.`;
          warn.hidden = false;
          return;
        }
        field.value = r.link;
        copy.disabled = false;
        length.textContent = `The link is ${thousands(r.link.length)} characters long.`;
        if (r.link.length > LIMITS.longLink) {
          warn.textContent = "This link is long. Some email and chat apps cut long links short; send the project file instead.";
          warn.hidden = false;
        }
      });
    }
    parts.push(
      h("h3", { class: "ws-panel__sub" }, "Or send the project file"),
      h("p", { class: "ws-hint" }, `One file with everything in “${page.name}”: the work in every tool and its comments. It can be opened on My workspace in any browser.`),
      h("div", { class: "ws-row" }, button("Download the project file", { id: "ws-share-file", onclick: () => downloadProject(status) })),
      status);
    E.share.replaceChildren(...parts);
  }

  async function makeLink(mode) {
    let data = null;
    try {
      data = JSON.parse(mode.slice(5));
    } catch (e) {
      data = null;
    }
    if (!data || typeof data !== "object") return { error: "The saved work couldn't be read, so it can't be put in a link. Send the project file instead." };
    try {
      const index = readIndex(page.storage);
      const p = findProject(index, page.id) || { uid: "", name: page.name };
      const meta = readMeta(page.storage, page.tool, page.id);
      const code = await encodeShare(makeShare({ tool: page.tool, data, title: meta ? meta.title : "", summary: meta ? meta.summary : "", project: p, author: index.author }));
      return { link: `${String(win.location.href).split("#")[0]}${SHARE_HASH}${code}` };
    } catch (e) {
      return { error: e && e.message ? e.message : "The link couldn't be made." };
    }
  }

  function copyLink(field, status) {
    const text = field.value;
    const fallback = () => {
      field.focus();
      field.select();
      let ok = false;
      try {
        ok = win.document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      say(status, ok ? "Copied the link." : "The link is selected: press Ctrl+C (or Cmd+C on a Mac) to copy it.", ok ? "ok" : "");
    };
    const clip = win.navigator && win.navigator.clipboard;
    if (!clip || typeof clip.writeText !== "function") return fallback();
    clip.writeText(text).then(() => say(status, "Copied the link.", "ok"), fallback);
  }

  function downloadProject(status) {
    flushAll();
    try {
      const file = toProjectFile(page.storage, page.id);
      if (!Object.keys(file.tools).length) {
        say(status, `There's nothing saved in “${page.name}” yet.`, "warn");
        return;
      }
      download(`${slug(page.name) || "project"}-project.json`, JSON.stringify(file));
      say(status, "Downloaded the project file.", "ok");
    } catch (e) {
      say(status, e.message, "warn");
    }
  }

  function download(name, text) {
    const blob = new Blob([text], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    win.document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // --- Comments panel

  function commentsMode() {
    if (isSample()) return "sample";
    return `on:${get(page.storage, `${key(page.tool)}.comments`) || ""}:${page.name}`;
  }

  function renderCount() {
    const E = page.els;
    const open = comments(page.storage, page.tool, page.id).filter((c) => !c.resolved).length;
    const text = `Comments (${open})`;
    if (E.commentsButton.textContent !== text) E.commentsButton.textContent = text;
  }

  function currentItems() {
    const raw = call("items");
    const out = [];
    for (const it of Array.isArray(raw) ? raw : []) {
      if (out.length >= LIMITS.items) break;
      if (!isObject(it)) continue;
      const id = line(it.id, LIMITS.itemId);
      const label = line(it.label, LIMITS.label);
      if (id && label) out.push({ id, label });
    }
    return out;
  }

  // keep: re-drawing because something changed elsewhere, so what's typed
  // in the form and where the focus is stay put.
  function renderComments(keep, focusId) {
    const E = page.els;
    const mode = commentsMode();
    const kept = keep && !E.comments.hidden ? {
      text: (E.comments.querySelector("#ws-comment-text") || {}).value || "",
      about: (E.comments.querySelector("#ws-comment-about") || {}).value || "",
      focus: win.document.activeElement && E.comments.contains(win.document.activeElement) ? win.document.activeElement.id : "",
    } : null;
    page.commentsMode = mode;
    const name = toolName();
    const parts = [panelTitle("ws-comments-title", `Comments on ${name} in “${page.name}”`)];
    if (mode === "sample") {
      parts.push(h("p", { id: "ws-comments-reason", class: "ws-reason" },
        "Comments are off while an example or a shared copy is on screen. Change it to make it your own work, or go back to your work."));
      E.comments.replaceChildren(...parts);
      return;
    }
    const items = currentItems();
    const itemIds = new Set(items.map((i) => i.id));
    const list = comments(page.storage, page.tool, page.id)
      .sort((a, b) => (a.resolved === b.resolved ? String(b.at || "").localeCompare(String(a.at || "")) : a.resolved ? 1 : -1));
    const status = h("p", { id: "ws-comments-status", class: "ws-status", role: "status" });
    if (!list.length) {
      parts.push(h("p", { class: "ws-hint", id: "ws-comments-empty" }, `No comments on ${name} in this project yet. Add one below, or open a comments file someone sent back.`));
    } else {
      const ul = h("ul", { class: "ws-comment-list", id: "ws-comment-list" });
      for (const c of list) ul.append(commentItem(c, itemIds));
      parts.push(ul);
    }

    const about = h("select", { id: "ws-comment-about", class: "ws-select" },
      h("option", { value: "" }, `The whole ${name}`),
      ...items.map((it, i) => h("option", { value: `i${i}` }, it.label)));
    const text = h("textarea", { id: "ws-comment-text", class: "ws-textarea", rows: "3", maxlength: LIMITS.text });
    const author = h("input", { type: "text", id: "ws-comment-author", class: "ws-input", maxlength: LIMITS.author, autocomplete: "name", value: readIndex(page.storage).author });
    author.addEventListener("change", () => saveAuthor(author.value));
    const form = h("form", { id: "ws-comment-form", class: "ws-comment-form", "aria-labelledby": "ws-comment-form-title" },
      h("h3", { id: "ws-comment-form-title", class: "ws-panel__sub" }, "Add a comment"),
      h("div", { class: "ws-grid" },
        h("label", { for: "ws-comment-about", class: "ws-label" }, "About"), about,
        h("label", { for: "ws-comment-text", class: "ws-label" }, "Comment"), text,
        h("label", { for: "ws-comment-author", class: "ws-label" }, "Your name"), author),
      h("div", { class: "ws-row" }, h("button", { type: "submit", id: "ws-comment-add", class: "ws-btn ws-primary" }, "Add comment")));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const pick = about.value ? items[Number(about.value.slice(1))] : null;
      saveAuthor(author.value);
      try {
        addComment(page.storage, page.tool, page.id, { about: pick || null, text: text.value, author: author.value });
      } catch (err) {
        say(status, err.message, "warn");
        text.focus();
        return;
      }
      renderComments(false, "ws-comment-text");
      renderCount();
      say(page.els.comments.querySelector("#ws-comments-status"), "Added your comment.", "ok");
    });

    const file = h("input", { type: "file", id: "ws-comments-file", accept: ".json,application/json", hidden: true });
    file.addEventListener("change", () => openCommentsFile(file, status));
    parts.push(form,
      h("div", { class: "ws-row ws-panel__foot" },
        button("Download comments to send back", { id: "ws-comments-download", onclick: () => downloadComments(status) }),
        button("Open a comments file", { id: "ws-comments-open", onclick: () => file.click() }),
        file),
      h("p", { class: "ws-hint" }, `The comments file has the comments from every tool in “${page.name}”. Send it to whoever shared the work with you; they open it here with Open a comments file.`),
      status);
    E.comments.replaceChildren(...parts);
    if (kept) {
      text.value = kept.text;
      if ([...about.options].some((o) => o.value === kept.about)) about.value = kept.about;
      const f = kept.focus && E.comments.querySelector(`#${kept.focus}`);
      if (f) f.focus();
    } else if (focusId) {
      const f = E.comments.querySelector(`#${focusId}`) || E.comments.querySelector(".ws-panel__title");
      if (f) f.focus();
    }
  }

  function commentItem(c, itemIds) {
    const name = toolName();
    const idPart = c.id.replace(/[^A-Za-z0-9_-]/g, "");
    const aboutLine = h("p", { class: "ws-comment__about" }, "About: ", h("strong", null, c.about ? c.about.label || c.about.id : `the whole ${name}`));
    if (c.about && c.about.id && typeof page.options.focusItem === "function") {
      if (itemIds.has(c.about.id)) {
        aboutLine.append(" ", button("Go to", { class: "ws-btn ws-mini", id: `ws-goto-${idPart}`, "aria-label": `Go to ${c.about.label || c.about.id}`, onclick: () => call("focusItem", c.about.id) }));
      } else {
        aboutLine.append(h("span", { class: "ws-muted" }, ` (no longer in the ${name})`));
      }
    }
    const meta = [c.author || "Someone", c.at ? shortDate(c.at, true) : ""].filter(Boolean).join(" · ") + (c.resolved ? " · Resolved" : "");
    const actions = h("div", { class: "ws-comment__actions" });
    const li = h("li", { class: `ws-comment${c.resolved ? " ws-comment--resolved" : ""}` },
      aboutLine,
      h("p", { class: "ws-comment__text" }, c.text),
      h("p", { class: "ws-comment__meta" }, meta),
      actions);
    const resolveId = `ws-resolve-${idPart}`;
    const fill = () => actions.replaceChildren(
      button(c.resolved ? "Reopen" : "Resolve", {
        id: resolveId,
        class: "ws-btn ws-mini",
        onclick: () => {
          setResolved(page.storage, page.tool, page.id, c.id, !c.resolved);
          renderComments(false, resolveId);
          renderCount();
          say(page.els.comments.querySelector("#ws-comments-status"), c.resolved ? "Reopened the comment." : "Resolved the comment.", "ok");
        },
      }),
      button("Delete", {
        id: `ws-delete-${idPart}`,
        class: "ws-btn ws-mini",
        onclick: () => {
          actions.replaceChildren(
            h("span", { class: "ws-confirm-text" }, "Delete this comment?"),
            button("Delete", {
              id: `ws-delete-yes-${idPart}`,
              class: "ws-btn ws-mini ws-danger",
              onclick: () => {
                deleteComment(page.storage, page.tool, page.id, c.id);
                renderComments(false, "ws-comments-title");
                renderCount();
                say(page.els.comments.querySelector("#ws-comments-status"), "Deleted the comment.", "ok");
              },
            }),
            button("Keep it", { id: `ws-delete-no-${idPart}`, class: "ws-btn ws-mini", onclick: () => { fill(); actions.querySelector(`#ws-delete-${idPart}`).focus(); } }));
          actions.querySelector(`#ws-delete-no-${idPart}`).focus();
        },
      }));
    fill();
    return li;
  }

  function saveAuthor(value) {
    const author = line(value, LIMITS.author);
    const index = readIndex(page.storage);
    if (index.author === author) return;
    index.author = author;
    try {
      put(page.storage, INDEX_KEY, JSON.stringify(index));
    } catch (e) {
      // The name goes with this comment anyway.
    }
  }

  function downloadComments(status) {
    try {
      const file = toCommentsFile(page.storage, page.id);
      if (!Object.keys(file.comments).length) {
        say(status, `There are no comments in “${page.name}” to send yet.`, "warn");
        return;
      }
      download(`${slug(page.name) || "project"}-comments.json`, JSON.stringify(file));
      say(status, "Downloaded the comments file.", "ok");
    } catch (e) {
      say(status, e.message, "warn");
    }
  }

  function openCommentsFile(input, status) {
    const f = input.files && input.files[0];
    input.value = "";
    if (!f) return;
    if (f.size > LIMITS.file) {
      say(status, MESSAGES.tooBig, "warn");
      return;
    }
    f.text().then((text) => {
      let parsed;
      try {
        parsed = parseFile(text);
      } catch (e) {
        say(status, e.message, "warn");
        return;
      }
      if (parsed.kind !== "comments") {
        say(status, `That's a ${parsed.kind} file, not a comments file. Open it on My workspace.`, "warn");
        return;
      }
      let r;
      try {
        r = mergeComments(page.storage, parsed.value);
      } catch (e) {
        say(status, e.message, "warn");
        return;
      }
      const here = r.project.id === page.id;
      const counts = r.added || r.updated
        ? `Added ${r.added} ${r.added === 1 ? "comment" : "comments"}${r.updated ? ` and updated ${r.updated}` : ""} in “${r.project.name}”.`
        : `Nothing new: those comments are already in “${r.project.name}”.`;
      renderComments(false, "ws-comments-open");
      renderCount();
      say(page.els.comments.querySelector("#ws-comments-status"), here ? counts : `${counts} Open that project to see them.`, "ok");
    }, () => say(status, "That file couldn't be read.", "warn"));
  }

  return {
    INDEX_KEY, DEFAULT_ID, DEFAULT_NAME, LIMITS, TOOLS, STAGES,
    toolById, dataKey,
    readIndex, writeIndex,
    createProject, renameProject, deleteProject, clearProject, setActive,
    toolState, projectSummary, readMeta, recordSaved, recordArrival,
    comments, addComment, setResolved, deleteComment, mergeComments,
    toProjectFile, toWorkspaceFile, toCommentsFile, parseFile, importProject,
    encodeShare, decodeShare, makeShare, readShare,
    usage, shortDate,
    // The page
    key, project, storage, saved, register, refresh, hasShare, receiveShare, noteArrival, requestPersist,
  };
});
