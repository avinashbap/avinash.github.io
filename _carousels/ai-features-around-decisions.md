---
title: "Design AI features around a decision, not a chat window"
kicker: AI in delivery
article: /ai-features-around-decisions/
question: "What's one decision in your team's week that AI could genuinely help with?"
---

# Design AI features around a decision, not a chat window

Most AI features start as a chat box, then quietly stop being used. Business analysts already have the tools to fix that.

---

## The gap

Nearly **9 in 10** organizations use AI regularly.

Only **37%** say it has added to EBIT (McKinsey, 2026).

---

## Start with the decision

Not "where can we add AI?" but **"which decision should this help someone make?"**

Who decides, how often, and what does a wrong call cost?

---

## Pick the right kind of AI

- **Classification**: will this order be late?
- **Forecasting**: how much should we reorder?
- **Ranking**: which one first?
- **Generation**: draft the email

---

## Use a decision table

| Days late | Value | Customer | What happens |
|---|---|---|---|
| Under 2 | Any | Any | No action (rule) |
| 2 or more | Under $500 | Standard | Default carrier (rule) |
| 2 or more | $500 or more | Standard | **AI suggests, planner decides** |
| Any | Any | Key account | **Planner decides** |

Rules stay plain logic. **AI belongs only in the judgment rows.**

---

## Draw the sequence diagram

![UML sequence diagram: the planner opens late orders, the screen asks the AI to rank them, the AI returns a ranking with reasons, and the planner accepts, edits or rejects it. Approvals update the ERP and log the approver, every outcome is saved as feedback, and if the AI is down the screen shows the plain list.](images/ai-sequence.png)

A person confirms. **Every outcome is logged.**

---

## Give every suggestion a state

![UML state diagram: a suggestion starts as Suggested and ends as Accepted (as is), Edited (changed), Rejected (with a reason) or Expired (no decision).](images/ai-states.png)

Every state is something you can count, so **your adoption metrics come for free**.

---

## Write the checks up front

Acceptance criteria for AI include **accuracy targets**, **a fallback** and **who reviews mistakes**, agreed before anyone builds.
