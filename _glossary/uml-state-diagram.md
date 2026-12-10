---
title: UML state diagram
description: A diagram showing the states something can be in, such as an order or a request, and the events that move it from one state to another.
date: 2026-12-08 21:08:27 +0530
related: [ai-features-around-decisions]
see_also: [uml-sequence-diagram, acceptance-criteria, user-story]
---

A state diagram (officially a state machine diagram in UML) describes the life of a single thing. Each rounded box is a state, such as *Draft*, *Submitted* or *Approved*. Each arrow is a transition, labeled with the event that causes it.

It's useful whenever something has a lifecycle with rules, for example:

- An order: placed, picked, shipped, delivered, returned
- A user story: idea, mockup, waiting for sign-off, ready, in development, done
- An AI suggestion: suggested, accepted, edited, rejected, expired

Drawing the states exposes questions that text requirements often miss. Can something go backward? Who is allowed to trigger each transition? What happens if nothing happens? It also gives you measures for free: count how many items are in each state, and how long they stay there.
