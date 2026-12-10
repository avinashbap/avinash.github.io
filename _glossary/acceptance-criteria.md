---
title: Acceptance criteria
description: The conditions a piece of work must meet before the business accepts it as done.
date: 2026-12-08 21:08:27 +0530
related: [ai-features-around-decisions, why-our-ba-backlog-kept-growing]
see_also: [user-story, definition-of-ready, decision-table]
---

Acceptance criteria turn a user story's intent into checks that anyone can verify. They're agreed before development starts, so developers, testers and the business share one definition of "working".

A common format comes from behavior-driven development:

> **Given** a ranked list of late orders, **when** the planner rejects a suggestion, **then** they must choose a reason, and the rejection is saved with the order number.

Good acceptance criteria:

- Describe behavior the user can see, not how it's built
- Cover what happens when things go wrong, not only the happy path
- Are specific enough to test, with real values where they matter
- Stay short. If a story needs fifteen criteria, it's probably two stories

For AI features, add criteria for behavior that varies: an evaluation set of real past cases, a target for accuracy, and what the feature does when it doesn't know.
