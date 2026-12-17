---
title: "Spec-driven development: the AI builds exactly what you wrote"
description: "AI coding agents now build software from written specs, and they take every word literally. What spec-driven development is, why it's really a business analysis story, and what an agent-ready spec needs."
date: 2026-12-17 10:00:00 +0530
tags:
  - AI in delivery
  - Business analysis
  - Product ownership
image: /assets/images/posts/spec-driven-development-business-analysts.png
linkedin_url: https://www.linkedin.com/feed/update/urn:li:activity:7539188889316470785/
---

For as long as I've been a business analyst, developers have been quietly fixing my requirements. They'd read "make the submit button pop," walk over to my desk, ask what I meant, and build something sensible.

AI coding agents don't walk over to your desk. They build exactly what you wrote.

<figure>
<img src="/assets/images/posts/spec-driven-development-literal-ai.gif" alt="A short animation titled: 4 specs, 1 very literal AI. A collage of four cases opens, then the camera zooms into each in turn. Vague words: the spec says make the submit button pop, and the button inflates and bursts. No measure: the home page must load fast, and it loads in 0.01 seconds because it is empty. No limits: show all the orders, and it shows 2,418,906 of them. No must-not: remove inactive users, the AI decides inactive means not online right now, and one user is left: you. Each case is stamped built exactly as written. The closing line reads: your AI builds exactly what you wrote, so write what you mean." width="800" height="800" loading="lazy">
<figcaption>Four requirements, all met. None of them is what anyone wanted.</figcaption>
</figure>

That's funny in a GIF. It's less funny in a pull request with forty changed files. And it's why one of the most talked-about practices in software right now, spec-driven development, is really a business analysis story.

## What spec-driven development is

The idea is simple: write a specification before asking an AI coding agent to write any code, and treat that spec as the source of truth for both the people and the agent.

The tools have arrived fast. GitHub's open-source Spec Kit walks an agent through four steps: specify (what and why), plan (the technical approach), break the plan into tasks, then implement. GitHub describes the shift as moving from "code is the source of truth" to "intent is the source of truth." Amazon's Kiro editor turns a request into three files, for requirements, design and tasks, and writes the requirements in a structured syntax called EARS. More on that below.

Birgitta Böckeler, writing on Martin Fowler's site, separates three levels of ambition:

| Level | What happens to the spec | What it asks of the analyst |
|---|---|---|
| Spec-first | Written for one change, then left behind | A clear spec for each change |
| Spec-anchored | Kept and updated as the feature evolves | Specs maintained like code: versioned and reviewed |
| Spec-as-source | People edit only the spec; the code is generated from it | The spec *is* the product, in every detail |

Most teams today are at the first level. The direction of travel is toward the third.

## Why this is a business analysis story

GitHub's own description of coding agents is "literal-minded pair programmers": excellent at pattern completion, not at mind reading. Give one a vague requirement and it doesn't ask a clarifying question. It guesses, then builds the guess, quickly and confidently.

That moves what I'd call the ambiguity tax. When people built from our requirements, a vague sentence cost a conversation. When an agent builds from them, a vague sentence gets built, at machine speed, and the cost shows up later in review, in rework, or in production.

Want to feel the ambiguity tax for yourself? Each round below is a requirement an agent would have to guess at. Tap the words it would take literally.

{% include vague-hunt.html inline=true %}

The skills that make a spec work for an agent aren't new. They're the core of business analysis: separating what from how, naming the edge cases, writing criteria someone can test, and controlling change. Spec-driven development just stops anyone from quietly compensating when those skills are missing.

## What an agent-ready spec needs

### 1. A structured way to write requirements

EARS, the Easy Approach to Requirements Syntax, came out of Rolls-Royce, where Alistair Mavin and colleagues developed it in 2009 while working on aero engine control requirements. It gives every requirement one of a few fixed shapes, so it's clear when the requirement applies and what must happen:

| Pattern | Example |
|---|---|
| Always true | The checkout shall show prices in the customer's currency. |
| Triggered by an event | When the customer submits an order, the system shall send a confirmation email within one minute. |
| While in a state | While the payment service is unavailable, the system shall queue orders for retry. |
| Unwanted behavior | If the card is declined, then the system shall keep the cart and show the reason. |
| Optional feature | Where the customer has a saved address, the system shall pre-fill it. |

The fourth pattern deserves the most attention. Agents are good at happy paths. The "if… then" requirements are where you tell them what to do when things go wrong, and they're the ones most often missing.

### 2. Non-goals and "must not" rules

An agent fills gaps generously. If the spec doesn't say "don't change the database schema" or "this release doesn't cover refunds," you may find it helpfully did both. List what's out of scope, and what the agent must never do, as plainly as what's in scope. I wrote more about this in [When an AI agent takes a shortcut](/ai-agent-shortcuts-root-causes/).

### 3. Examples as acceptance criteria

Concrete examples beat abstract rules, for agents as much as for people. Given/When/Then scenarios, including the boundary cases, give the agent something to check its work against. They also become the tests that catch it when the code drifts. There's a practical guide in [How to write acceptance criteria](/how-to-write-acceptance-criteria/).

### 4. A shared vocabulary

If the spec says "customer" in one place, "account holder" in another and "user" in a third, an agent may build three concepts. A short glossary of domain terms, used consistently, prevents a whole class of bugs. (This site keeps [one for business analysis](/glossary/).)

### 5. The why, written down

When code is regenerated from a spec, the reasons behind decisions are the first thing lost. Record the important ones next to the requirement: why the limit is 30 days, why approval needs two people. Spec Kit has a place for project-wide principles it calls a constitution. Whatever you call it, it's the context that stops a later regeneration from "fixing" a deliberate choice.

### 6. IDs and traceability

Number your requirements. When tasks, tests and code changes refer to those numbers, a change to the spec becomes a visible, reviewable change request instead of a quiet edit. It's old-fashioned traceability, and it matters more now that the downstream work is generated.

## The new analyst loop

Spec-driven development changes where a business analyst's attention pays off most:

- **Review the plan, not just the result.** The agent's plan is where a misreading is cheapest to catch. Ten minutes on the plan saves an afternoon on the code.
- **Treat a spec change like a code change.** Version it, review it, and look at the diff before anything is regenerated.
- **Watch for spec drift.** When someone fixes the code by hand and doesn't update the spec, the next regeneration quietly undoes the fix.

## Where it goes wrong

Spec-driven development isn't a free lunch, and the people writing about it most carefully say so.

- **Sizing.** Böckeler asked Kiro to fix a small bug and got four user stories with sixteen acceptance criteria: "a sledgehammer to crack a nut." Size the spec to the change.
- **Review burden.** Generated specs can run to pages of repetitive text. If nobody reads them carefully, they're decoration.
- **Different code each time.** The same spec can produce different code on different runs, which is why deterministic tests still matter.
- **No agreed way to judge a spec yet.** Thoughtworks notes there's no systematic way to evaluate specs, and that over-formal specs can slow feedback down.

The answer to all four is familiar: small specs, short feedback loops, and acceptance criteria that do the checking. It doesn't have to become waterfall. It's what good agile requirements always looked like, held to a higher standard because the reader takes every word literally.

## The bigger point

Spec-driven development doesn't replace business analysis. It removes the people who used to quietly compensate for weak requirements. The spec is now read by something that will never walk over to your desk and ask what you meant.

So here's a question to try on your own backlog: if an AI agent built your last user story exactly as written, what would you get?

## Sources

- Den Delimarsky, [Spec-driven development with AI: get started with a new open source toolkit](https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/), The GitHub Blog, 2 September 2025
- Kiro, [Specs: concepts](https://kiro.dev/docs/specs/concepts/), Kiro documentation
- Birgitta Böckeler, [Understanding spec-driven development: Kiro, spec-kit, and Tessl](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html), martinfowler.com, 15 October 2025
- Liu Shangqi, [Spec-driven development: unpacking one of 2025's key new AI-assisted engineering practices](https://www.thoughtworks.com/en-de/insights/blog/agile-engineering-practices/spec-driven-development-unpacking-2025-new-engineering-practices), Thoughtworks, 4 December 2025
- Alistair Mavin, Philip Wilkinson, Adrian Harwood and Mark Novak, [Easy Approach to Requirements Syntax (EARS)](https://research.manchester.ac.uk/en/publications/easy-approach-to-requirements-syntax-ears/), 17th IEEE International Requirements Engineering Conference, 2009
