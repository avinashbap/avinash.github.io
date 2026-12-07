---
title: "Why our BA backlog kept growing (and it wasn't the analysts)"
description: "Our business analysis backlog grew every sprint. The constraint wasn't analyst capacity but how long decisions took. Here are the three changes we made."
date: 2026-12-07 10:00:00 +0530
tags:
  - Business analysis
  - Agile
  - Product ownership
image: /assets/images/posts/why-our-ba-backlog-kept-growing.png
# After you share this post on LinkedIn, paste the post's link here so readers can join the discussion:
# linkedin_url: https://www.linkedin.com/posts/...
---

Every sprint, the list of stories waiting on business analysis got a little longer. The obvious reading was that the analysts were the bottleneck: too much work, not enough people, maybe not moving fast enough.

That reading was wrong, and it took us a while to see why.

## Where the stories were actually waiting

When we traced a handful of stories from idea to development, the pattern was clear. Most of the analysis was done. The stories had acceptance criteria, edge cases and mockups. They were waiting for someone on the business side to review them and say yes.

Reviews happened when stakeholders had time, and they rarely had time. So stories sat. Under pressure to keep developers busy, some went into a sprint anyway, half confirmed. Then the questions arrived mid-sprint. What should happen when the price code has expired? Which users can change this flag? Does this apply to orders that came in from the website? Each question meant a pause, a message, a wait, and sometimes rework on code that was already written.

The backlog wasn't telling us the analysts were slow. It was telling us that decisions were slow.

## Three changes we made

### 1. One path for every story

Every story now moves through the same stages: idea, mockup, sign-off, development. Nothing skips a stage, and the stage is visible in the backlog tool, so anyone can see where a story is waiting and on whom.

This can look like process for its own sake. In practice it did one useful thing: it turned "waiting for review" from an invisible state into a visible one. It's much easier to ask a stakeholder for thirty minutes when you can show them the stories waiting on their decision.

### 2. Sign-off in the meeting, not in the inbox

We already had a daily discussion with the business leads. We started using part of it to walk through mockups and stories and decide on the spot.

A review sitting in someone's inbox competes with everything else in that inbox. A review on a shared screen, with the people who need to decide in the room, often takes a few minutes. Questions get answered while everyone still has the context, and the decision is recorded right away.

### 3. Fully baked, or it waits

This is the hard one. A story doesn't enter a sprint until it's signed off, even when the team has capacity and the story looks almost ready.

An idle developer feels worse than a delayed feature. That feeling is exactly what pushed half-ready stories into sprints in the first place. But a half-defined story almost always costs more than waiting: the developer builds on assumptions, the questions come back anyway, and the fix lands late, when it's most expensive.

Two habits make this rule easier to keep. First, we try to hold a small buffer of signed-off stories, so there's always ready work to pull. Second, when a change is genuinely uncertain, such as a setting that many parts of the system depend on, we run a short spike to map the impact before writing the story, instead of discovering it during development.

## How to tell if this is your problem

You may have the same bottleneck if:

- Developers ask "what should happen when…" in the middle of building a story
- Stories get reopened mid-sprint because a rule was never confirmed
- Sign-offs arrive by email days after the analysis was finished
- Your analysts are busy all the time, but the number of ready stories stays flat

If more than one of those sounds familiar, adding analysts probably won't help much. Speeding up decisions will.

## What I took from it

It's still a work in progress. Stakeholders are busy for good reasons, and no process makes that go away. But the lesson has stuck with me: a business analyst's job isn't only to write good stories. It's to get decisions made, on time, by the people who own them. Sometimes the most useful thing you can do is make the waiting visible and bring the decision into the room.

Where does your team's backlog actually get stuck: definition, review or development?
