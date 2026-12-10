---
title: Precision and recall
description: Two measures of how well an AI system flags the right things. Precision is how many of its flags are correct, and recall is how many of the real cases it catches.
date: 2026-12-08 21:08:27 +0530
related: [ai-features-around-decisions]
see_also: [human-in-the-loop, acceptance-criteria, decision-table]
---

Imagine an AI feature that flags orders likely to ship late.

- **Precision**: of the orders it flagged, how many really were late? Low precision means false alarms.
- **Recall**: of all the orders that were late, how many did it flag? Low recall means missed cases.

There's usually a trade-off. Flag more orders and you'll catch more late ones (higher recall), but planners will see more false alarms (lower precision). Flag fewer and the alerts get more reliable, but more late orders slip through.

Which matters more is a business decision, not a technical one. If a missed late order costs a key customer, recall matters most. If planners are already overloaded and will ignore noisy alerts, precision matters most. Either way, it belongs in the requirements, with a target that can be tested against a set of real past cases.
