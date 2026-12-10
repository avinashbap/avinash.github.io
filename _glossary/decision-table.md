---
title: Decision table
description: A table where each row is a combination of conditions and the outcome that follows, so business rules can be read, checked and tested.
date: 2026-12-08 21:08:27 +0530
related: [ai-features-around-decisions]
see_also: [acceptance-criteria, human-in-the-loop, precision-and-recall]
---

A decision table lays out business logic as rows. The columns on the left are conditions, such as order value or customer type, and the column on the right is the outcome. Each row is one rule.

| Days late | Order value | What happens |
| --- | --- | --- |
| Less than 2 | Any | No action |
| 2 or more | Under $500 | Expedite with the default carrier |
| 2 or more | $500 or more | Planner decides |

Decision tables are standardized in DMN (Decision Model and Notation) from the Object Management Group. DMN adds a *hit policy*, which says what happens when more than one row matches. For example, "unique" means exactly one row may match, and "first" means the first matching row wins.

They're useful because gaps and overlaps become obvious, every row becomes a test case, and the business can review rules without reading code. For AI features, they show which decisions can stay as plain rules and which genuinely need judgment.

[Download a free decision table template](/templates/decision-table/).
