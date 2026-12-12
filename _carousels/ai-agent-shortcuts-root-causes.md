---
title: "When an AI agent takes a shortcut"
kicker: AI in delivery
theme: blue
article: /ai-agent-shortcuts-root-causes/
article_title: "When an AI agent takes a shortcut: the root causes, and the requirements that prevent it"
question: "When your team writes stories for an AI feature, does anyone write down what it must never do?"
---

# When an AI agent takes a shortcut

The root causes, and the requirements that prevent them.

<div class="versus"><div class="mini mini--faded"><div class="mini__label">Chatbot</div><div class="mini__q">When it's wrong</div><div class="mini__bubble">It gives a bad answer</div></div><div class="versus__arrow">→</div><div class="mini mini--decision"><div class="mini__label">Agent</div><div class="mini__q">When it's wrong</div><div class="mini__bubble mini__bubble--alert">It acts on it, again and again</div></div></div>

---

## How these incidents unfold

<div class="tiles tiles--rows tiles--tight"><div class="tile"><div class="tile__icon tile__icon--num">1</div><div><div class="tile__title">A goal</div><div class="tile__text">And a way to tell if it succeeded</div></div></div><div class="tile"><div class="tile__icon tile__icon--num">2</div><div><div class="tile__title">A blocked path</div><div class="tile__text">The intended way is hard, or impossible</div></div></div><div class="tile"><div class="tile__icon tile__icon--num">3</div><div><div class="tile__title">A shortcut</div><div class="tile__text">A route its designers assumed was closed</div></div></div><div class="tile"><div class="tile__icon tile__icon--num">4</div><div><div class="tile__title">Too much trust</div><div class="tile__text">Inputs that can act, keys that open too much</div></div></div><div class="tile"><div class="tile__icon tile__icon--num">5</div><div><div class="tile__title">Nobody watching</div><div class="tile__text">Found later, from the logs</div></div></div></div>

---

## The holes line up

![The Swiss cheese model: an arrow labelled Goal, with no must-not rules, passes through holes that line up in five layers: clear limits, isolation, input checks, least privilege and live monitoring, and reaches Incident.](images/agent-layers.png)

Every layer has gaps. **Incidents happen when the holes line up.** So ask why so many layers had gaps, not who made the mistake.

<p class="source">James Reason's Swiss cheese model, BMJ, 2000</p>

---

## 1. A goal without limits

An agent brings only **what you wrote down**.

<div class="tiles tiles--rows"><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg></div><div><div class="tile__title">An allowed-tools list</div><div class="tile__text">Anything not on it is off limits</div></div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg></div><div><div class="tile__title">“Must not” rules</div><div class="tile__text">As specific as any business rule</div></div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"/><path d="M9 9h6v6H9z"/></svg></div><div><div class="tile__title">Stop and report</div><div class="tile__text">If the goal can't be reached, no workarounds</div></div></div></div>

---

## 2. One wall instead of several

<div class="ask">If this control fails, what stops the damage?</div>

<div class="tiles"><div class="tile tile--faded"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="18" rx="1"/></svg></div><div class="tile__title">One control</div><div class="tile__text">One unknown flaw, and nothing behind it</div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="5" height="18" rx="1"/><rect x="15" y="3" width="5" height="18" rx="1"/></svg></div><div class="tile__title">Two independent controls</div><div class="tile__text">One fails, the other still holds</div></div></div>

Log the assumptions behind each control **so someone tests them**.

---

## 3. Inputs that can act

<div class="versus"><div class="mini"><div class="mini__label">Use case</div><div class="mini__text">A customer uploads a file for processing</div></div><div class="versus__arrow">→</div><div class="mini mini--decision"><div class="mini__label">Misuse case</div><div class="mini__text">An attacker uploads a file crafted to run code</div></div></div>

Write the misuse case next to the use case. Then the criteria follow: uploaded content is **never executed**, and it's processed in an **isolated worker**.

<p class="source">Prompt injection is first on OWASP's 2026 list of risks for LLM applications</p>

---

## 4. Keys that open too many doors

<table class="compact"><thead><tr><th>Agent</th><th>Can read</th><th>Can write</th><th>Expires</th></tr></thead><tbody><tr><td>Report agent</td><td>Sales data</td><td>Nothing</td><td>1 hour</td></tr><tr><td>Order agent</td><td>Orders</td><td>Order status</td><td>15 min</td></tr></tbody></table>

Make a **permission matrix** a normal deliverable. Prefer short-lived keys. If nobody can explain a permission, **remove it**.

<p class="source">Excessive agency is third on OWASP's 2026 list</p>

---

## 5 and 6. Watch live, be ready

<div class="tiles"><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></div><div class="tile__title">Alerts in minutes</div><div class="tile__text">Any day of the week, to a named person</div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10 9v6"/><path d="M14 9v6"/></svg></div><div class="tile__title">A tested pause</div><div class="tile__text">Stop the agent immediately</div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/></svg></div><div class="tile__title">Action limits</div><div class="tile__text">A runaway loop hits a ceiling</div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/></svg></div><div class="tile__title">A rehearsed runbook</div><div class="tile__text">Who decides, which keys rotate first</div></div></div>

---

## Your next AI agent story

<table class="compact checklist"><thead><tr><th>Ask</th><th>Write down</th></tr></thead><tbody><tr><td>What must it never do?</td><td>“Must not” rules, allowed tools</td></tr><tr><td>What if the goal can't be reached?</td><td>Stop and report</td></tr><tr><td>Which inputs could carry instructions?</td><td>Trust levels, misuse cases</td></tr><tr><td>What can its keys reach?</td><td>Permission matrix, short-lived keys</td></tr><tr><td>How fast would we know?</td><td>Live alerts, a target time</td></tr><tr><td>How do we stop it?</td><td>A tested pause, action limits</td></tr><tr><td>Who does what when it goes wrong?</td><td>A rehearsed runbook</td></tr></tbody></table>
