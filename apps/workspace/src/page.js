/*
 * My workspace: what the page shows, worked out without the DOM, so the
 * tests can run it in Node. The page itself is src/app.js.
 *
 * Everything here reads and writes through AvinashWorkspace
 * (../shared/workspace.js), passing the storage in, like the functions
 * there. Nothing here touches the page or the network.
 *
 *   cards(storage)            one card per project, active first, with the
 *                             tools grouped by stage and a suggested next stage
 *   hasAnyWork(storage)       false when nothing is saved anywhere (the empty state)
 *   usageLine(bytes)          "1.2 MB of about 5 MB", and how full that is
 *   describeFile(storage, f)  what an opened file holds and the choices for it
 *   openFile(storage, f, c)   does the chosen thing and says what happened
 *   packEntries / packScripts / runPack / buildPack / packMarkdown / clipboardHtml
 *                             the project pack: which tools to load, calling
 *                             each tool's pack(), and the document they make
 *
 * Runs in the browser (window.WorkspacePage) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../../shared/workspace.js"));
  } else {
    root.WorkspacePage = factory(root.AvinashWorkspace);
  }
})(typeof self !== "undefined" ? self : this, function (W) {
  "use strict";

  // Most browsers keep about 5 MB for one site's saved work.
  const QUOTA = 5 * 1024 * 1024;
  const SHARED_SCRIPTS = Object.freeze(["../shared/import.js", "../shared/handoff.js", "../shared/backlog.js"]);
  const MAX_MARKDOWN = 1024 * 1024;
  const MAX_SVG = 2 * 1024 * 1024;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // ---------------------------------------------------------------------------
  // Small helpers

  function line(v, max) {
    if (typeof v !== "string" && typeof v !== "number") return "";
    return String(v).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, max).trim();
  }

  function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many || `${one}s`}`;
  }

  function list(words) {
    if (words.length <= 1) return words.join("");
    return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  }

  function slug(text) {
    return line(text, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  }

  function toDate(now) {
    const t = now instanceof Date ? now.getTime() : typeof now === "number" ? now : typeof now === "string" ? Date.parse(now) : NaN;
    return new Date(isNaN(t) ? Date.now() : t);
  }

  // "10 December 2026", the same in every language setting.
  function longDate(now) {
    const d = toDate(now);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  // "2026-12-10", for file names.
  function fileDate(now) {
    const d = toDate(now);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // "340 KB", "1.2 MB".
  function formatBytes(bytes) {
    const n = typeof bytes === "number" && isFinite(bytes) && bytes > 0 ? bytes : 0;
    if (n < 1024 * 1024) return `${n ? Math.max(1, Math.round(n / 1024)) : 0} KB`;
    return `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
  }

  // How much of the browser's space the tools use: the words, a share from 0
  // to 1 for the meter, and "ok", "high" (over 70%) or "full" (over 90%).
  function usageLine(bytes) {
    const share = Math.min(1, Math.max(0, (Number(bytes) || 0) / QUOTA));
    return {
      text: `${formatBytes(bytes)} of about ${formatBytes(QUOTA)}`,
      share,
      level: share >= 0.9 ? "full" : share >= 0.7 ? "high" : "ok",
    };
  }

  // A link to a tool in a project. A downloaded copy opened as a file needs
  // index.html spelled out.
  function toolHref(toolId, projectId, protocol) {
    const page = protocol === "file:" ? "index.html" : "";
    return `../${toolId}/${page}?project=${encodeURIComponent(projectId || W.DEFAULT_ID)}`;
  }

  // Text in Markdown that should read as typed: names and titles.
  function mdText(s) {
    return String(s).replace(/([\\`*_[\]<>#|])/g, "\\$1");
  }

  // ---------------------------------------------------------------------------
  // Projects

  // One card per project, the active one first: its tools grouped by stage,
  // and the next stage with no work as "Suggested next". A tool with
  // comments but no work is listed too, so the comments can be found.
  function cards(storage) {
    const index = W.readIndex(storage);
    const order = index.projects.slice().sort((a, b) => (a.id === index.active ? -1 : b.id === index.active ? 1 : 0));
    return order.map((p) => card(storage, p.id)).filter(Boolean);
  }

  function card(storage, id) {
    const s = W.projectSummary(storage, id);
    if (!s) return null;
    let comments = 0;
    const stages = W.STAGES.map((stage) => {
      const tools = s.tools.filter((t) => t.stage === stage.id);
      const work = [];
      const notStarted = [];
      for (const t of tools) {
        comments += t.comments;
        if (!t.hasWork && !t.comments) {
          notStarted.push({ id: t.id, name: t.name });
          continue;
        }
        const meta = t.meta || { updated: null, title: "", summary: "", from: [] };
        const last = meta.from.length ? meta.from[meta.from.length - 1] : null;
        work.push({
          id: t.id,
          name: t.name,
          hasWork: t.hasWork,
          title: meta.title,
          summary: meta.summary,
          updated: meta.updated,
          comments: t.comments,
          openComments: t.openComments,
          from: last ? { id: last.tool, name: (W.toolById(last.tool) || {}).name || last.tool, at: last.at } : null,
        });
      }
      return { id: stage.id, label: stage.label, hint: stage.hint, work, notStarted, hasWork: work.some((w) => w.hasWork) };
    });
    // Suggested next: the first stage without work after the first one with
    // work (a project that starts in Define isn't sent back to Discover), or
    // else the first stage without work.
    const first = stages.findIndex((st) => st.hasWork);
    const next = stages.find((st, i) => i > first && !st.hasWork) || stages.find((st) => !st.hasWork) || null;
    return {
      id: s.project.id,
      uid: s.project.uid,
      name: s.project.name,
      isDefault: s.project.id === W.DEFAULT_ID,
      active: s.active,
      updated: s.updated,
      bytes: s.bytes,
      withWork: s.withWork,
      openComments: s.openComments,
      comments,
      stages,
      suggested: next ? { id: next.id, label: next.label, hint: next.hint, tool: next.notStarted[0] || null } : null,
    };
  }

  function hasAnyWork(storage) {
    const index = W.readIndex(storage);
    return index.projects.some((p) => {
      const s = W.projectSummary(storage, p.id);
      return s && (s.withWork > 0 || s.tools.some((t) => t.comments > 0));
    });
  }

  // The line under a project's name: "Updated 10 Dec · 3 tools with work · 2 open comments".
  function cardMeta(c) {
    const parts = [];
    if (c.updated) parts.push(`Updated ${W.shortDate(c.updated)}`);
    parts.push(c.withWork ? `${plural(c.withWork, "tool")} with work` : "Nothing saved yet");
    if (c.openComments) parts.push(plural(c.openComments, "open comment"));
    return parts.join(" · ");
  }

  // What Delete project or Clear My work will remove, for the confirm step.
  function removeText(c) {
    const what = [];
    if (c.withWork) what.push(`the work in ${plural(c.withWork, "tool")}`);
    if (c.comments) what.push(plural(c.comments, "comment"));
    if (!what.length) {
      return c.isDefault
        ? `Clear “${c.name}”? There's nothing saved in it, so nothing changes.`
        : `Delete “${c.name}”? There's nothing saved in it yet, so only the project's name goes.`;
    }
    const lost = `${list(what)} from this browser, along with any backups of earlier work`;
    if (c.isDefault) {
      return `Clear “${c.name}”? This removes ${lost}. “${c.name}” stays, empty. This can't be undone, so download the project file first if you might want it again.`;
    }
    return `Delete “${c.name}”? This removes the project and ${lost}. This can't be undone, so download the project file first if you might want it again.`;
  }

  // ---------------------------------------------------------------------------
  // Opening a file

  function projectByUid(index, uid) {
    return (uid && index.projects.find((p) => p.uid === uid)) || null;
  }

  function toolNames(tools) {
    return Object.keys(tools).filter((id) => tools[id].data !== null).map((id) => (W.toolById(id) || {}).name || id);
  }

  // What's in a file from parseFile, in plain words, with the choices for it.
  // Each choice has an id for openFile, a button label and a line saying
  // what it does. No choices (and a reason) when it can't be opened here.
  function describeFile(storage, parsed) {
    const index = W.readIndex(storage);
    const { kind, value } = parsed;
    if (kind === "project") {
      const name = value.project.name || "Opened project";
      const mine = projectByUid(index, value.project.uid);
      const tools = toolNames(value.tools);
      const lines = [tools.length
        ? `A project file for “${name}”, with work in ${plural(tools.length, "tool")}: ${list(tools)}.`
        : `A project file for “${name}”, with no work in it yet.`];
      const choices = [];
      if (mine) {
        lines.push(`You already have this project here, as “${mine.name}”.`);
        choices.push({
          id: "update",
          label: `Update “${mine.name}”`,
          help: "Each tool in the file replaces that tool's work in your project. Your earlier work in each one is kept as a backup, tools that aren't in the file stay as they are, and new comments are added.",
        });
        choices.push({
          id: "new",
          label: "Add it as a new project",
          help: `Leaves “${mine.name}” as it is and adds the file as another project next to it.`,
        });
      } else {
        choices.push({ id: "new", label: "Add the project", help: "Adds it as a new project in this browser. Nothing you already have changes." });
      }
      return { kind, title: name, lines, choices, reason: "" };
    }
    if (kind === "workspace") {
      const names = value.projects.map((p) => {
        const mine = projectByUid(index, p.project.uid);
        return { name: p.project.name || "Opened project", here: mine ? mine.name : "" };
      });
      const here = names.filter((n) => n.here);
      const lines = [`A file with ${plural(names.length, "project")}: ${list(names.map((n) => `“${n.name}”`))}.`];
      const choices = [];
      if (here.length) {
        lines.push(here.length === names.length
          ? "You already have all of them here."
          : `You already have ${list(here.map((n) => `“${n.here}”`))} here.`);
        choices.push({
          id: "merge",
          label: here.length === names.length ? "Update them all" : "Update the ones I have, add the rest",
          help: "Projects you already have are updated tool by tool, with your earlier work kept as a backup in each tool. Projects you don't have are added.",
        });
        choices.push({
          id: "all-new",
          label: "Add them all as new projects",
          help: "Leaves your projects as they are and adds every project in the file next to them.",
        });
      } else {
        choices.push({ id: "all-new", label: names.length === 1 ? "Add the project" : "Add the projects", help: "Adds them as new projects in this browser. Nothing you already have changes." });
      }
      return { kind, title: names.length === 1 ? names[0].name : `${plural(names.length, "project")}`, lines, choices, reason: "" };
    }
    // Comments
    const name = value.project.name || "a project";
    const count = Object.values(value.comments).reduce((n, l) => n + l.length, 0);
    const mine = projectByUid(index, value.project.uid);
    const from = value.author ? ` from ${value.author}` : "";
    const lines = [`A comments file${from} for “${name}”, with ${plural(count, "comment")}.`];
    if (!mine) {
      return {
        kind,
        title: name,
        lines,
        choices: [],
        reason: `“${name}” isn't in this browser, so there's nowhere to put the comments. Open the project file first, then this comments file.`,
      };
    }
    return {
      kind,
      title: name,
      lines,
      choices: [{
        id: "comments",
        label: `Add the comments to “${mine.name}”`,
        help: "Adds the comments you don't have yet and takes any that were resolved or reopened since. Opening the same file twice adds nothing.",
      }],
      reason: "",
    };
  }

  // Does what the person chose for a file. Returns { message, projectIds }
  // (the projects it changed). Throws an Error with a plain message when it
  // can't (storage full, the project went away in another tab…).
  function openFile(storage, parsed, choice, now) {
    const { kind, value } = parsed;
    if (kind === "project") {
      if (choice !== "new" && choice !== "update") throw new Error("Choose what to do with the file.");
      const r = W.importProject(storage, value, choice, now);
      if (choice === "new") {
        return { message: `Added “${r.project.name}”${r.tools.length ? ` with work in ${plural(r.tools.length, "tool")}` : ""}.`, projectIds: [r.project.id] };
      }
      const kept = r.backups.length ? ` Your earlier work in ${plural(r.backups.length, "tool")} is kept as a backup.` : "";
      return { message: `Updated “${r.project.name}”: ${plural(r.tools.length, "tool")} brought in.${kept}`, projectIds: [r.project.id] };
    }
    if (kind === "workspace") {
      if (choice !== "merge" && choice !== "all-new") throw new Error("Choose what to do with the file.");
      let added = 0;
      let updated = 0;
      let backups = 0;
      const ids = [];
      for (const p of value.projects) {
        const mine = choice === "merge" ? projectByUid(W.readIndex(storage), p.project.uid) : null;
        const r = W.importProject(storage, p, mine ? "update" : "new", now);
        ids.push(r.project.id);
        backups += r.backups.length;
        if (mine) updated++;
        else added++;
      }
      const parts = [];
      if (added) parts.push(`added ${plural(added, "project")}`);
      if (updated) parts.push(`updated ${plural(updated, "project")}`);
      const said = list(parts);
      const kept = backups ? ` Your earlier work in ${plural(backups, "tool")} is kept as a backup.` : "";
      return { message: `${said.charAt(0).toUpperCase()}${said.slice(1)}.${kept}`, projectIds: ids };
    }
    if (kind === "comments") {
      if (choice !== "comments") throw new Error("Choose what to do with the file.");
      const r = W.mergeComments(storage, value, now);
      if (!r.added && !r.updated) return { message: `Nothing new: those comments are already in “${r.project.name}”.`, projectIds: [r.project.id] };
      const up = r.updated ? ` and updated ${r.updated}` : "";
      return { message: `Added ${plural(r.added, "comment")}${up} in “${r.project.name}”.`, projectIds: [r.project.id] };
    }
    throw new Error("That file can't be opened here.");
  }

  // ---------------------------------------------------------------------------
  // The project pack

  // The tools with work in a project, in stage order, with what each saved
  // (parsed; `readable` is false when it isn't JSON).
  function packEntries(storage, projectId) {
    const out = [];
    for (const t of W.TOOLS) {
      const state = W.toolState(storage, t.id, projectId);
      if (!state.hasWork) continue;
      let saved;
      let readable = true;
      try {
        saved = JSON.parse(storage.getItem(W.dataKey(t.id, projectId)));
      } catch (e) {
        saved = undefined;
        readable = false;
      }
      out.push({ tool: t, saved, readable, meta: state.meta });
    }
    return out;
  }

  // The scripts the pack needs, in order: the shared ones first (some tools'
  // code uses them), then each tool's own core files.
  function packScripts(entries) {
    const out = entries.length ? SHARED_SCRIPTS.slice() : [];
    for (const e of entries) for (const s of e.tool.scripts) out.push(`../${e.tool.id}/${s}`);
    return out;
  }

  // Calls a tool's pack(saved) and checks what comes back: { title, markdown,
  // svg } or null. Never throws.
  function runPack(api, saved) {
    if (!api || typeof api.pack !== "function") return null;
    let r;
    try {
      r = api.pack(saved);
    } catch (e) {
      return null;
    }
    if (!r || typeof r !== "object") return null;
    let markdown = "";
    let title = "";
    let svg = "";
    try {
      markdown = typeof r.markdown === "string" ? r.markdown.slice(0, MAX_MARKDOWN) : "";
      title = line(r.title, 200);
      svg = typeof r.svg === "string" && r.svg.length <= MAX_SVG && /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(r.svg) ? r.svg.trim() : "";
    } catch (e) {
      return null;
    }
    if (!markdown.trim() && !svg) return null;
    return { title, markdown, svg };
  }

  // The pack document: the project's name, the date, and a section for each
  // tool with work, in stage order. `lookup(globalName)` returns a tool's
  // code (window[globalName] in the page). A tool without pack(), or whose
  // pack() gives nothing, is listed with ok false: "No summary yet".
  function buildPack(project, entries, lookup, now) {
    const sections = entries.map((e) => {
      let api = null;
      try {
        api = lookup(e.tool.global) || null;
      } catch (err) {
        api = null;
      }
      const r = e.readable ? runPack(api, e.saved) : null;
      const stage = W.STAGES.find((s) => s.id === e.tool.stage) || { label: "" };
      return {
        id: e.tool.id,
        name: e.tool.name,
        stage: e.tool.stage,
        stageLabel: stage.label,
        title: r ? r.title || (e.meta && e.meta.title) || "" : (e.meta && e.meta.title) || "",
        markdown: r ? r.markdown : "",
        svg: r ? r.svg : "",
        ok: Boolean(r),
      };
    });
    return {
      id: project.id,
      name: project.name,
      date: longDate(now),
      dateIso: fileDate(now),
      sections,
    };
  }

  function sectionHeading(s) {
    return s.title ? `${s.name}: ${s.title}` : s.name;
  }

  // The whole pack as one Markdown file.
  function packMarkdown(pack) {
    const out = [`# ${mdText(pack.name)}`, "", `Project pack, ${pack.date}.`, ""];
    if (!pack.sections.length) out.push("Nothing is saved in this project yet.", "");
    for (const s of pack.sections) {
      out.push(`## ${mdText(sectionHeading(s))}`, "");
      if (s.ok && s.markdown.trim()) out.push(s.markdown.replace(/\r\n?/g, "\n").replace(/\s+$/, ""), "");
      else if (s.ok) out.push(`_The diagram is in the printed pack, and in ${mdText(s.name)}._`, "");
      else out.push(`_No summary yet. Open ${mdText(s.name)} to see this work._`, "");
    }
    return `${out.join("\n").replace(/\n+$/, "")}\n`;
  }

  function svgDataUrl(svg) {
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }

  // The pack as HTML for the clipboard, so it pastes into Word, Outlook,
  // Confluence or Teams with its headings and tables. Tables get inline
  // borders, which the pasted copy needs. Every text is escaped; the tools'
  // Markdown goes through AvinashMarkdown.toHtml, which escapes too.
  function clipboardHtml(pack, toHtml, escapeHtml) {
    const cell = "border:1px solid #8A93A3;padding:4px 8px;vertical-align:top";
    const styled = (html) => html
      .replace(/<table>/g, '<table style="border-collapse:collapse">')
      .replace(/<th( align="\w+")?>/g, (m, a) => `<th${a || ""} style="${cell};background:#E9EDF3;font-weight:bold;text-align:${a ? a.slice(8, -1) : "left"}">`)
      .replace(/<td( align="\w+")?>/g, (m, a) => `<td${a || ""} style="${cell};text-align:${a ? a.slice(8, -1) : "left"}">`);
    const out = [`<h1>${escapeHtml(pack.name)}</h1>`, `<p>Project pack, ${escapeHtml(pack.date)}.</p>`];
    if (!pack.sections.length) out.push("<p>Nothing is saved in this project yet.</p>");
    for (const s of pack.sections) {
      out.push(`<h2>${escapeHtml(sectionHeading(s))}</h2>`);
      if (s.ok) {
        if (s.markdown.trim()) out.push(styled(toHtml(s.markdown)));
        if (s.svg) out.push(`<p><img alt="${escapeHtml(`Diagram from ${s.name}`)}" src="${escapeHtml(svgDataUrl(s.svg))}"></p>`);
      } else {
        out.push(`<p><em>No summary yet. Open ${escapeHtml(s.name)} to see this work.</em></p>`);
      }
    }
    return out.join("\n");
  }

  // "#pack=<id>" opens the pack for that project.
  function parseHash(hash) {
    const m = /^#pack=([A-Za-z0-9-]{1,40})$/.exec(String(hash || ""));
    return m ? { view: "pack", id: m[1] } : { view: "home", id: "" };
  }

  return {
    QUOTA, SHARED_SCRIPTS,
    formatBytes, usageLine, toolHref, longDate, fileDate, slug, plural, list,
    cards, card, hasAnyWork, cardMeta, removeText,
    describeFile, openFile,
    packEntries, packScripts, runPack, buildPack, packMarkdown, clipboardHtml, sectionHeading, svgDataUrl,
    parseHash,
  };
});
