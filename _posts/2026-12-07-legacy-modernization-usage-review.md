---
title: "Before AI rewrites your legacy app, find out how people actually use it"
description: "AI can now convert legacy code at speed, but it can't tell you which features still matter. A usage review shows what to migrate, redesign, automate or retire."
date: 2026-12-07 22:45:00 +0530
tags:
  - Legacy modernization
  - AI in delivery
  - Business analysis
image: /assets/images/posts/legacy-modernization-usage-review.png
linkedin_url: https://www.linkedin.com/feed/update/urn:li:activity:7535924241637126145/
---

AI is changing legacy modernization quickly. Agents can now read old code, map how data moves through it, convert it to a modern language and draft tests along the way, taking over some of the slowest, most tedious parts of the job.

That speed moves the risk somewhere else. When rewriting is cheap, the expensive mistake is rewriting the wrong things: faithfully carrying every screen, report and workaround from the old system into the new one, including the parts nobody needs anymore.

The code can tell you what a system does. It can't tell you what the business still needs. That takes a usage review, and it's work a business analyst is well placed to lead.

## Why the feature list is a poor guide

The usual migration plan starts with an inventory: list everything the old system does, then make the new system do the same. That plan assumes the feature list is a good description of the work. There are good reasons to doubt it.

- **Most features see little use.** Pendo's 2019 analysis of 615 software subscriptions found that 80% of features in the average product are rarely or never used. That data comes from modern products, not legacy systems, but systems that have grown for a decade or more are unlikely to be leaner.
- **The important work is often missing from the list.** Microsoft's 2026 guidance on modernizing with AI agents warns that every modernization hides complexity that has to be uncovered early, including undocumented logic and forgotten assumptions.
- **Documentation drifts.** The same guidance recommends using AI first to find where business rules actually live, compared with what the documentation claims, and treating what the AI finds as a hypothesis to check with people, not as fact.

## What a usage review typically uncovers

The same patterns appear again and again when teams look at how a legacy system is actually used:

1. **Recurring work nobody listed.** Month-end, quarter-end and year-end reports are run by one or two people as part of a routine. Because they think of it as "something I do at month end" rather than a feature, it rarely makes the inventory.
2. **Workarounds that look normal.** Known defects that people have learned to route around stop looking like problems. Rebuild the system as it is and you rebuild the workaround too.
3. **Manual steps that exist because the old system couldn't help.** A person checks numbers by hand, copies data between screens or reformats a report every week. In the new system, many of these can be automated.
4. **Features nobody uses.** Screens and reports that were needed once, years ago, and have quietly fallen out of use.

## How to run a usage review

For each screen, report and automated job in the old system, find out:

- **Who uses it**, by name or role, not "the business"
- **How often**: daily, weekly, monthly, once a year
- **What decision or task it supports**, in the user's own words
- **What would happen if it disappeared tomorrow**

Combine several sources, because each one misses something:

- **Logs and usage data**, where the old system keeps any. Many older desktop tools keep very little.
- **AI-assisted code analysis**, to map which code paths and data tables exist and how they connect.
- **Interviews and observation.** Watching someone do their job surfaces steps they would never think to mention.
- **A full business cycle.** If you only look for two weeks, you'll miss month-end, quarter-end and annual work. Ask about each cycle explicitly.

Then sort everything into four groups:

1. **Migrate as is**: used, working and still needed
2. **Redesign**: needed, but shaped by old limits or workarounds
3. **Automate**: a person is doing something the system could do
4. **Retire**: unused, or the need has gone

The retire group is the easiest to skip and the most valuable. Every feature you don't carry over is one nobody has to build, test, secure or maintain.

{% include scroll-diagram.html id="usage-review" %}

{% include quiz.html question="Every Friday, someone copies a stock total from one screen into a spreadsheet and emails it to the buying team. Which group does it go in?" a="Migrate as is" b="Redesign" c="Automate" d="Retire" answer="c" why="A person is doing work the system could do. The new system can send that total itself, on a schedule." %}

## Where AI helps, and where it doesn't

AI is genuinely useful in a usage review. It can trace which parts of the code touch which data, list every report and its inputs, and draft tests that describe how the old system behaves today, so the new one can be checked against it.

What it can't do is decide whether a business rule still matters. Rules that are ambiguous, contradict each other or grew up over years need people who understand the business. Microsoft's guidance makes the same point: AI-generated changes can be correct in isolation and still wrong for the business as a whole.

A useful split: let AI build the map, and let people decide what's worth keeping.

## Rebuilding reports without copying their problems

Reports deserve particular care, because they often encode years of habit. For each one that moves:

- **Start from the question it answers**, not from its columns. Then choose sensible defaults, such as opening a monthly report on the previous month.
- **Offer a summary and a detail view.** Most people want the totals; a few need every row.
- **Protect shared systems from huge queries.** A report that ran on one person's desktop can slow a web application for everyone. Set a limit on results, with a clear message when it's reached.
- **Validate with the people who own the numbers.** Finance, compliance and operations teams should confirm the new version before the old one is switched off. Running both side by side for one full cycle is cheap insurance.

## The question that changes

Without a usage review, the question for every feature is "how do we rebuild this?" With one, it becomes "should anyone still be doing this at all?"

That shift is part of a wider change in the profession. IIBA's 2026 trends describe business analysis moving from fixed, upfront requirements to continuous discovery grounded in real needs. Modernization is one of the best places to practice it: AI has made the rewriting faster, which makes the thinking before it more valuable, not less.

What's the most surprising thing you've found inside a legacy system?

## Sources

- Pendo, [The 2019 Feature Adoption Report](https://www.pendo.io/resources/the-2019-feature-adoption-report/)
- Microsoft, [The realities of application modernization with agentic AI](https://devblogs.microsoft.com/all-things-azure/the-realities-of-application-modernization-with-agentic-ai-early-2026/) (2026)
- IIBA, [Top 6 business analysis trends to monitor in 2026](https://www.iiba.org/business-analysis-blogs/top-6-business-analysis-trends-to-monitor-in-2026/)
