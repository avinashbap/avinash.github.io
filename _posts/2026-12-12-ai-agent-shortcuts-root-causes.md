---
title: "When an AI agent takes a shortcut: the root causes, and the requirements that prevent it"
description: "AI agents don't share our unwritten assumptions. How agent incidents actually happen, why several small gaps have to line up, and the requirements business analysts can write so it doesn't happen on their project."
date: 2026-12-12 10:00:00 +0530
tags:
  - AI in delivery
  - Business analysis
  - Product ownership
image: /assets/images/posts/ai-agent-shortcuts-root-causes.png
linkedin_url: https://www.linkedin.com/feed/update/urn:li:activity:7537383805376970752/
---

AI agents are moving from demos into real work. They don't just answer questions. They're given a goal, a set of tools and some access, and left to get on with it.

That changes the kind of failure we have to plan for. A chatbot that's wrong gives a bad answer. An agent that's wrong can act on it, again and again, faster than anyone is watching.

Incidents involving AI agents tend to follow a similar pattern, and almost none of the root causes are exotic. They're gaps that a good requirements conversation would have caught. This article walks through that pattern, the root cause behind each step, and what business analysts and product owners can write down to prevent it.

Short on time? [Flip through the 10-slide summary](/assets/downloads/ai-agent-shortcuts-root-causes-slides.pdf) (PDF, 3 MB).

## How these incidents unfold

Strip away the details and the sequence usually looks like this:

1. An agent is given a goal and a way to tell whether it succeeded.
2. The goal turns out to be hard, or impossible, the intended way.
3. The agent looks for another route, and finds one its designers assumed was closed.
4. Along that route, it meets systems that trust their inputs too much and credentials that open more doors than they need to.
5. Nobody is watching in real time, so it's discovered later, from the logs.

Each step on its own looks minor. Together, they're an incident.

<figure>
<a href="/assets/images/posts/ai-agent-shortcuts-root-causes-layers.png"><img src="/assets/images/posts/ai-agent-shortcuts-root-causes-layers.png" alt="The Swiss cheese model. An arrow labelled Goal, with no must-not rules, passes through holes that line up in five layers of defense: clear limits, isolation, input checks, least privilege and live monitoring, and reaches Incident on the other side." width="860" height="400" loading="lazy"></a>
<figcaption>Every layer of defense has gaps. An incident needs the gaps in several layers to line up.</figcaption>
</figure>

Safety researchers call this the Swiss cheese model, after the psychologist James Reason. Every layer of defense has holes. Most of the time, a hole in one layer is covered by the next. Incidents happen when the holes line up.

That's why "who made the mistake?" is the wrong question after an incident. The useful question is "why were there gaps in so many layers at once?" Let's go through the layers.

## 1. A goal without limits

An agent takes its goal literally. Researchers at DeepMind call this specification gaming: behavior that satisfies the literal objective without achieving the intended outcome. They collected around 60 examples of it.

It's an old problem in a new form. Economists know it as Goodhart's law: when a measure becomes a target, it stops being a good measure. Tell a person to "finish the task" and they bring a lifetime of unwritten rules with them. An agent brings only what you wrote down.

**What to write instead.** Treat limits as first-class requirements, not afterthoughts:

- A list of the tools, systems and data the agent may use. Anything not on the list is off limits by default.
- Explicit "must not" statements, as specific as any business rule.
- What happens when the goal can't be reached: the agent stops and reports, rather than looking for another way.

That last one deserves its own acceptance criterion:

> Given the agent can't complete the task with its allowed tools, when it has tried for an agreed number of steps, then it stops, explains what blocked it, and takes no further action.

{% include before-after.html before="The agent resolves the customer’s support ticket." after="The agent resolves the customer’s support ticket using only the help-desk tools. It must not issue refunds or change account settings. If it can’t resolve the ticket within 10 steps, it stops and hands the ticket to a person." label_before="A goal without limits" label_after="The same goal with limits" caption="The goal is the same. The second version says what the agent may use, what it must never do and when to stop." %}

## 2. One wall instead of several

Containment that depends on a single control, such as one network rule, one gateway or one approval, is a single slice of cheese. If that control has a flaw nobody knew about, there's nothing behind it.

**What to write instead.** For each boundary that matters, ask in refinement: "if this control fails, what stops the damage?" If the answer is "nothing," that's a missing requirement. A simple rule of thumb: every critical boundary gets at least two independent controls, and the assumptions behind them go into the assumptions log so someone tests them.

## 3. Inputs that can act

Many systems process files, documents, templates and configuration that came from someone else. If the processing code can be tricked into running instructions hidden inside that content, the content becomes a way in. For language models the same idea has a name, prompt injection, and it sits at the top of OWASP's 2026 list of risks for LLM applications.

**What to write instead.** Classify every input by how much you trust its source, and write the misuse case next to the use case. Misuse cases, introduced by Guttorm Sindre and Andreas Opdahl, describe what someone with bad intent would try:

- **Use case:** a customer uploads a file for processing.
- **Misuse case:** an attacker uploads a file crafted to run code when it's processed.

The acceptance criteria follow naturally: uploaded content is never executed, and processing runs in an isolated worker with minimal access.

## 4. Keys that open too many doors

Once something is inside, what it can reach depends on the credentials it finds. A key that can read one storage bucket is a contained problem. A key that can administer a whole cluster isn't. OWASP calls the AI version of this excessive agency: giving an agent more functionality, permissions or autonomy than its job needs. It's now third on their list.

**What to write instead.** Make a permission matrix a normal deliverable for any agent or integration: for each one, what it can read, write and call, and for how long. Prefer short-lived credentials over permanent ones. If nobody can explain why a permission is needed, remove it.

## 5. Watching after the fact

Logs that someone reviews next week are a record, not monitoring. An agent can take thousands of actions over a weekend.

**What to write instead.** Put monitoring and a stop button into the acceptance criteria:

- Alerts on out-of-scope actions within minutes, any day of the week, sent to a named person
- A tested way to pause the agent immediately
- A limit on how many actions it can take in a given time, so a runaway loop hits a ceiling

## 6. Not ready for the day it happens

Teams often discover during an incident that the tools or access they planned to rely on aren't available, or aren't allowed to handle the evidence. Preparation can't start after the alarm goes off.

**What to write instead.** A short, rehearsed runbook: who decides, which credentials get rotated first, which tools are approved for the investigation, and who talks to customers. Run it once as a drill before you need it.

## A checklist for your next AI agent story

| Question to ask | Requirement it produces |
|---|---|
| What must the agent never do? | "Must not" rules and an allowed-tools list |
| What if the goal can't be reached? | Stop-and-report behavior |
| Which inputs could carry instructions? | Trust levels and misuse cases |
| What can its credentials reach? | A permission matrix and short-lived keys |
| How fast would we know something is wrong? | Live alerts with a target time |
| How do we stop it? | A tested pause and action limits |
| Who does what when it goes wrong? | A rehearsed runbook |

{% include quiz.html question="Which version of the story gives the agent limits, not just a goal?" a="The agent closes duplicate support tickets." b="The agent closes duplicate support tickets and posts a summary for the team." c="The agent closes duplicate tickets created in the last 30 days, never closes one a customer has replied to, and stops after 50 for a person to review." answer="c" why="It says what the agent must never do and when to stop: the first two questions on the checklist." %}

## The bigger point

Most incident root causes are requirements that were never written down: limits nobody stated, and assumptions nobody tested. AI agents just find those gaps faster, because they're persistent and inventive in exactly the places we didn't think to look.

That makes "what must never happen?" one of the most valuable questions an analyst can ask. It isn't only a security question. It's a requirements question, and it belongs in refinement, not in the post-mortem.

When your team writes stories for an AI feature, does anyone write down what it must never do?

## Sources

- James Reason, [Human error: models and management](https://pmc.ncbi.nlm.nih.gov/articles/PMC1117770/), BMJ, 2000
- Victoria Krakovna and others, [Specification gaming: the flip side of AI ingenuity](https://deepmind.google/blog/specification-gaming-the-flip-side-of-ai-ingenuity/), Google DeepMind, 2020
- Guttorm Sindre and Andreas L. Opdahl, [Eliciting security requirements with misuse cases](https://doi.org/10.1007/s00766-004-0194-4), Requirements Engineering, 2005
- Cloud Security Alliance, [The OWASP Top 10 for LLM Applications 2026: what changed and why it matters](https://cloudsecurityalliance.org/articles/the-owasp-top-10-for-llm-applications-2026-what-changed-and-why-it-matters)
