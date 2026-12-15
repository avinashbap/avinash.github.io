---
title: "I get paid to ask why: the fun side of business analysis"
description: "From the outside, business analysis looks like meetings and documents. From the inside, it's detective work, word games and puzzles. A light tour, with games, a quiz and free tools to try."
date: 2026-12-17 10:00:00 +0530
tags:
  - Business analysis
  - Product ownership
image: /assets/images/posts/fun-side-of-business-analysis.png
---

Every four-year-old has the same superpower. They ask "why?" until the nearest adult gives up and says "because I said so." Most of us grow out of it. Business analysts turned it into a job.

My job title says business analyst. What I actually do is ask "why?" until someone walks to the whiteboard, draws a box and says, "Oh. *That's* the problem." It's one of the most satisfying moments in software, and it isn't in any job description.

From the outside, business analysis looks like meetings, documents and very long spreadsheets. From the inside, it's closer to a set of games. Here are five of them, and where you can play each one.

## 1. Detective work: keep asking why

Toyota made a method out of the four-year-old's question. Taiichi Ohno, the father of the Toyota Production System, taught people to ask "why?" five times to get from a problem to its root cause.

It works just as well on requests:

- "We need an export to Excel." *Why?*
- "So I can send the numbers to finance." *Why do they need them from you?*
- "They can't open the report." *Why not?*
- "Nobody gave them access."

The real requirement is "give finance access to the report." The export button was never the point. Watching a request turn into a completely different, much smaller problem is the detective's reward, and it happens more often than you'd think.

**Where to play:** the [Five whys](/play/five-whys/) game takes about four minutes to dig from a symptom to a root cause. For real workshops, the [Interview Question Builder](/apps/interview-questions/) has 152 requirements questions to pick from, so you walk in with more than "why?".

## 2. Word hunting: catch the vague words

Every requirements document has a few words hiding in it that sound fine and mean nothing: "fast", "easy to use", "as soon as possible". Researchers have a name for them: requirements smells. One study ran a smell detector over real industrial requirements and found between 26 and 41 of them in every thousand words.

Karl Wiegers, one of the best-known writers on requirements, keeps a whole list of words to avoid, from "user-friendly" and "robust" to "seamless" and "flexible". None of them tells a tester what to check.

Hunting them down is oddly satisfying, a bit like popping bubble wrap. Try a few rounds:

{% include vague-hunt.html %}

## 3. Puzzles: fill in the decision table

Give me a paragraph of business rules and an empty decision table, and I'm happy for an hour. Every row is one combination of conditions, and every empty cell is a question nobody has answered yet. It's like a crossword, except each blank square is a bug you get to prevent.

{% include quiz.html question="Orders over $50 ship free, and members always ship free. How many rows does a decision table need?" a="Two: one for each rule." b="Three: members, big orders and everyone else." c="Four: every combination of member and order size." answer="c" why="Two yes-or-no conditions make four combinations. Writing all four is how you spot the question nobody asked: what about an order of exactly $50?" %}

**Where to play:** the [Decision Table Builder](/apps/decision-table-builder/#sample=free-shipping) has a free-shipping example ready, with a third condition added: domestic or international. Watch four rows become eight. It checks every combination and shows you the cases no rule covers.

## 4. Building blocks: split the story

A story that's too big to finish in a sprint is like a box of building blocks tipped onto the floor. Everything's there, but nothing's built. The fun is in finding the thinnest slice that still works from start to finish, shipping it, then adding the next block.

"Customers can manage their account" becomes "customers can change their email address". It's small enough to finish this week and real enough for someone to use.

**Where to play:** the [Story Splitter](/apps/story-splitter/#sample=manage-customer-accounts) suggests ways to slice a big story (try the "Manage customer accounts" example), and the [User Story Map](/apps/story-map/) shows how the slices line up into releases. Then someone has to decide what goes first: [Prioritise under pressure](/play/prioritise/) gives you ten requests, twenty points and one launch.

## 5. Spring cleaning: switch something off

Here's one nobody expects. Some of the most satisfying BA work is finding things to *remove*. Any system that's been around for a while has reports nobody opens and screens nobody visits. Every one you retire is one less thing to test, migrate and maintain.

Asking "does anyone still use this?" and hearing a long silence is the best kind of silence in a meeting.

**Where to play:** the [Usage Review Sorter](/apps/usage-review-sorter/) sorts the screens, reports and jobs of an old system into migrate, redesign, automate or retire.

## Want to level up?

If this sounds more fun than you expected, there's more to try on this site:

- **[The games](/play/):** a daily BA challenge (one question a day, so keep your streak going), a stakeholder inbox full of "quick questions", meeting bingo for your next status call, and "What kind of BA are you?" with a card you can share. You earn stickers as you explore, and three of them are secret.
- **[The BA path](/ba-path/):** write your own BA charter, then work through eight missions. A progress ring fills up as you go.
- **[Interview prep](/ba-interview-prep/):** 32 common business analyst interview questions with model answers, and a practice mode.
- **[Free tools](/tools/):** more than 20 tools for analysts, product owners and project managers. They run in your browser, so nothing you paste is uploaded, and [My workspace](/workspace/) keeps your work in projects you can share.
- **[The home page](/):** Sticky, the site's cartoon sticky note, has a new tip for you, and stars in [a short comic](/play/comic/). And yes, there's dark mode for late-night backlog refinement.

## The serious bit

Underneath the fun, each game does a serious job. The whys find the real problem. The word hunt makes requirements testable. The tables catch gaps before testers do. The splits get value to users sooner. The deletions cut cost.

Fun isn't the opposite of rigor. In business analysis, it's often how the rigor gets done.

What's the most fun part of your BA or product work? Tell me in the comments.

## Sources

- Institute for Healthcare Improvement, [5 Whys: Finding the Root Cause](https://www.ihi.org/library/tools/5-whys-finding-root-cause)
- Henning Femmer, Daniel Méndez Fernández, Stefan Wagner and Sebastian Eder, [Rapid quality assurance with Requirements Smells](https://arxiv.org/abs/1611.08847), Journal of Systems and Software, 2017
- Karl Wiegers, [Words to avoid in requirements](https://www.oir.caltech.edu/twiki_oir/pub/Keck/NGAO/SystemsEngineeringGroup/Wiegers_Words_to_Avoid_Requirements.pdf), from *Software Requirements*, 2nd edition
