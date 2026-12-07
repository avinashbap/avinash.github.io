---
title: "Why BA backlogs keep growing (and it's usually not the analysts)"
description: "When the backlog of stories waiting on business analysis grows every sprint, the constraint is rarely analyst capacity. It's how long decisions take. Here's how to spot it and three changes that help."
date: 2026-12-07 10:00:00 +0530
last_modified_at: 2026-12-07 23:00:00 +0530
tags:
  - Business analysis
  - Agile
  - Product ownership
image: /assets/images/posts/why-our-ba-backlog-kept-growing.png
linkedin_url: https://www.linkedin.com/feed/update/urn:li:share:7535746378740797441/
---

It's a familiar pattern on agile teams: every sprint, the list of stories waiting on business analysis gets a little longer. The obvious diagnosis is that the analysts are the bottleneck. There's too much work and not enough people, or the people aren't moving fast enough.

That diagnosis is often wrong, and acting on it, usually by adding analysts, rarely fixes the problem.

## Where stories actually wait

Trace a handful of stories from idea to development and a different picture tends to appear. Most of the analysis is done. The stories have acceptance criteria, edge cases and mockups. What they're waiting for is a decision: someone on the business side to review them and say yes.

Reviews happen when stakeholders have time, and stakeholders rarely have time. So stories sit. Under pressure to keep developers busy, some slip into a sprint half confirmed. Then the questions arrive mid-sprint: what should happen when a price has expired, which users are allowed to change a setting, does this rule apply to orders from every channel? Each question means a pause, a message, a wait, and sometimes rework on code that's already written.

This is expensive. In PMI's Pulse of the Profession research on requirements management, 47% of unsuccessful projects missed their goals because of inaccurate requirements management. Stories that enter development before they're truly agreed are one of the most common ways that happens.

The growing backlog isn't saying the analysts are slow. It's saying decisions are slow.

## How to tell which one you have

Before changing anything, measure where stories spend their time. Track each story through simple stages, such as idea, in analysis, waiting for review, ready and in development, and look at how long they stay in each.

- If most of the time is spent **in analysis**, capacity or skills may genuinely be the constraint.
- If most of the time is spent **waiting for review**, more analysts will only produce more stories waiting for the same people. Queues grow when work arrives faster than it can be finished, and here the slow step is the decision, not the analysis.

## Three changes that help

### 1. Give every story one visible path

Every story moves through the same stages, for example idea, mockup, sign-off, development, and nothing skips a stage. The current stage is visible in the backlog tool, so anyone can see where a story is waiting and on whom.

This can look like process for its own sake. Its real value is turning "waiting for review" from an invisible state into a visible one. It's much easier to ask a busy stakeholder for thirty minutes when you can show them exactly which stories are waiting on their decision.

### 2. Decide together, not by inbox

A review sitting in someone's inbox competes with everything else in that inbox. A review on a shared screen, with the people who need to decide in the room, often takes a few minutes. Questions get answered while everyone still has the context, and the decision is recorded straight away.

Most teams already have a regular meeting with their business owners. Setting aside part of it to walk through mockups and stories and decide on the spot is one of the cheapest changes a team can make.

### 3. Fully baked, or it waits

This is the hard one. A story doesn't enter a sprint until it's signed off, even when the team has capacity and the story looks almost ready. Many teams write this down as a definition of ready.

An idle developer feels worse than a delayed feature, and that feeling is exactly what pushes half-ready stories into sprints. But a half-defined story almost always costs more than waiting: the developer builds on assumptions, the questions come back anyway, and the fix lands late, when it's most expensive.

Two habits make the rule easier to keep. First, hold a small buffer of signed-off stories, so there's always ready work to pull. Second, when a change is genuinely uncertain, such as a setting that many parts of a system depend on, run a short spike to map its impact before writing the story, instead of discovering it during development.

## Signs this is your problem

You may have a decision bottleneck rather than an analysis one if:

- Developers ask "what should happen when…" in the middle of building a story
- Stories get reopened mid-sprint because a rule was never confirmed
- Sign-offs arrive by email days after the analysis was finished
- Your analysts are busy all the time, but the number of ready stories stays flat

If more than one of these sounds familiar, adding analysts probably won't help much. Speeding up decisions will.

## The bigger point

The profession is moving in the same direction. In IIBA's 2025 Global State of Business Analysis report, 76% of practitioners said business analysis plays a larger role in strategic decision-making. A business analyst's job isn't only to write good stories. It's to get decisions made, on time, by the people who own them. Sometimes the most useful thing you can do is make the waiting visible and bring the decision into the room.

Where does your team's backlog actually get stuck: definition, review or development?

## Sources

- PMI, [Requirements Management: A Core Competency for Project and Program Success](https://www.pmi.org/learning/thought-leadership/pulse/core-competency-project-program-success) (Pulse of the Profession)
- IIBA, [Top 6 business analysis trends to monitor in 2026](https://www.iiba.org/business-analysis-blogs/top-6-business-analysis-trends-to-monitor-in-2026/), citing the 2025 Global State of Business Analysis report
