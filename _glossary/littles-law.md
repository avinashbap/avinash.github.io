---
title: Little's Law
description: A queueing rule that links how much work is waiting, how fast it's finished, and how long each item waits.
date: 2026-12-08 21:08:27 +0530
related: [why-our-ba-backlog-kept-growing]
see_also: [backlog-refinement, definition-of-ready, spike]
---

Little's Law, proved by John Little in 1961, says that in a stable system:

> **Average items in the system = average arrival rate × average time each item spends in it**

Rearranged for a backlog, it gives a quick estimate of waiting time:

> **Average wait ≈ items waiting ÷ items completed per week**

If 30 stories are waiting for business sign-off and the business signs off about 10 a week, a new story will wait roughly three weeks for its decision. Adding analysts won't change that number. It will only add more stories to the queue. Shortening the wait means signing off faster, or letting fewer stories into the queue.

The law describes long-run averages, so it's a guide rather than a prediction for any single story. But it's a simple, convincing way to show stakeholders where time is really going.
