---
title: "How to write acceptance criteria that testers and developers actually use"
description: "Testable acceptance criteria cover the edges and leave nothing to guess. A practical method with Given/When/Then examples and a free generator."
date: 2026-12-15 10:00:00 +0530
tags:
  - Business analysis
  - Agile
  - User stories
image: /assets/images/posts/how-to-write-acceptance-criteria.png
---

Most teams write acceptance criteria. Far fewer write criteria that anyone opens again after refinement. The developer builds from the conversation they remember, the tester writes their own cases from scratch, and the criteria sit in the ticket, technically complete and practically unused.

That usually isn't laziness. It's because the criteria don't answer the questions people actually have when they build and test: what exactly counts as done, what happens at the limits, and what happens when something goes wrong.

Here's a way to write criteria that answer those questions, with examples you can copy.

## What acceptance criteria are for

[Acceptance criteria](/glossary/acceptance-criteria/) are the conditions a [user story](/glossary/user-story/) must meet to be accepted. They do three jobs:

1. **They define done.** Everyone can tell, without debate, whether the story is finished.
2. **They become the tests.** A tester should be able to turn each criterion into a test with no extra meetings.
3. **They surface questions early.** Writing them forces the decisions that would otherwise arrive mid-sprint.

If your criteria don't do the second job, they won't do the first one either.

{% include before-after.html before="The order should work correctly." after="Given an order total of $501, when the customer places the order, then the order waits for approval and the customer sees “Awaiting approval”." label_before="Can’t be tested" label_after="Can be tested" caption="A tester can turn the second one into a test without asking anyone." %}

## Start with the rules, not the format

Before writing a single Given/When/Then, list the rules in plain words, one per line. Take a simple story:

> As a customer, I want to place an order, so that I get my items delivered.

The rules behind it might be:

- Orders over $500 need approval.
- Show an error if the delivery date is in the past.
- The delivery address is required.
- Up to 10 items per order.
- Checkout should be fast.

This list is where most of the real work happens. Each line is a decision someone has made, or should make. If you can't write the rule plainly, the story isn't ready.

## Turn each rule into scenarios

Given/When/Then is a simple, structured way to write each scenario:

- **Given** the starting situation
- **When** the person does something
- **Then** the result you can check

The happy path comes first:

```
Scenario: Place an order with valid details
  Given a customer with 3 items in the basket
  And a delivery address
  When the customer places the order
  Then the order is confirmed
  And the customer sees an order number
```

Then write one scenario for each side of every rule. "Orders over $500 need approval" is really two scenarios: one where approval is needed and one where it isn't.

## Test the edges, not just the middle

Most defects live at the limits. Wherever a rule has a number, write a scenario just under it, at it, and just over it:

```
Scenario: Order just under the approval limit
  Given an order total of $499.99
  When the customer places the order
  Then the order is confirmed without approval

Scenario: Order exactly at the approval limit
  Given an order total of $500.00
  When the customer places the order
  Then the order is confirmed without approval

Scenario: Order just over the approval limit
  Given an order total of $500.01
  When the customer places the order
  Then the order waits for approval
```

The middle scenario is the one that matters most. "Over $500" and "$500 or more" are different rules, and writing the exact-limit case forces someone to say which one the business meant. The same goes for dates (yesterday, today, tomorrow) and for counts (9, 10 and 11 items).

## Write the unhappy paths too

For every required field, invalid input and failed check, write what should happen:

```
Scenario: Delivery address missing
  Given an order with no delivery address
  When the customer places the order
  Then the order is not placed
  And the customer sees "Enter a delivery address"
```

Being specific about the message matters. "An error is shown" passes even if the error is useless.

## Replace vague words with numbers

"Checkout should be fast" can't be tested, because no two people agree on what fast means. The same goes for easy, simple, user-friendly, intuitive, quickly and secure. Each one needs a number or an observable result:

| Vague | Testable |
|---|---|
| Checkout should be fast | The order confirmation appears within 2 seconds |
| The form should be easy to use | A first-time customer can place an order without help |
| Search returns results quickly | Results appear within 1 second for up to 10,000 products |

If nobody can give you the number, you've found a question for refinement, which is exactly what criteria are supposed to do.

{% include mini-checker.html %}

## A quick checklist

Before a story goes to refinement, check its criteria against these:

- Every rule has at least one scenario for each side of it.
- Every number has an under, at and over scenario.
- Every required field and invalid input has an unhappy path.
- Every result can be checked by someone who wasn't in the conversation.
- No vague words are left.
- Steps follow Given, When, Then order, with one action in the When.

The [Definition of Ready template](/templates/definition-of-ready/) includes these checks alongside the rest of what a story needs before a sprint.

## Do it faster with the free generator

I built the [Acceptance Criteria Generator](/apps/acceptance-criteria-generator/) to do the mechanical part of this. Type the story and the rules, one per line, and it drafts the scenarios: the happy path, both sides of each rule, the under, at and over cases for every number, and the unhappy paths for required fields. It flags vague words like "fast", and exports Markdown, Gherkin or CSV for your backlog tool. It runs entirely in your browser, so nothing you type leaves your computer.

It won't make the decisions for you, and it isn't meant to. It gives you a complete first draft in a minute, so refinement time goes on the questions that matter: is $500 itself inside the limit, what should the error say, and how fast is fast.

If your stories need a check before that, the [Story Checker](/apps/story-checker/) reviews a story and its criteria for vague words, size and missing pieces.

## The short version

Write the rules in plain words first. Turn each rule into scenarios for both sides. Test every limit just under, at and just over. Write what happens when things go wrong. Replace every vague word with a number. Criteria written this way get used, because they're the fastest route to knowing what done means.
