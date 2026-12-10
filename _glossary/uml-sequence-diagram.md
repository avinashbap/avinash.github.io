---
title: UML sequence diagram
description: A diagram showing how people and systems exchange messages over time, step by step from top to bottom.
date: 2026-12-08 21:08:27 +0530
related: [ai-features-around-decisions]
see_also: [uml-state-diagram, human-in-the-loop, user-story]
---

A sequence diagram is one of the interaction diagrams in UML, the Unified Modeling Language. Each participant, such as a user, a screen, a service or a database, gets a vertical lifeline. Arrows between lifelines are messages, read from top to bottom in time order.

Boxes called *combined fragments* show variations:

- **alt**: alternative paths, such as "approved" or "rejected"
- **opt**: a step that only happens sometimes
- **loop**: a step that repeats

For business analysts, a sequence diagram is a fast way to agree on a flow before writing stories. It makes the hard questions visible. Who confirms? What data moves where? What is logged? What happens when a system is slow or unavailable? Each arrow is often a candidate story, and each alternative path becomes acceptance criteria.
