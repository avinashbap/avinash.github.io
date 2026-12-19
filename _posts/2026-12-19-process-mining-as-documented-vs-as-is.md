---
title: "Lasagna on paper, spaghetti in production: process mining for business analysts"
description: "Every documented process looks tidy. The event log rarely agrees. What process mining is, how analysts can use it to find the process that really runs, and what to do with the gap."
date: 2026-12-19 10:00:00 +0530
tags:
  - Business analysis
  - Legacy modernization
image: /assets/images/posts/process-mining-as-documented-vs-as-is.png
linkedin_url: https://www.linkedin.com/feed/update/urn:li:share:7539364047549521920/
---

Every process I've ever documented was lasagna: neat layers, one clear path, signed off in a workshop. Then someone pulled the event log, and it served spaghetti.

<figure>
<img src="/assets/images/posts/process-mining-lasagna-spaghetti.gif" alt="A short animation styled as a metro map. The Order-to-Cash line, as documented, is a tidy route with six stops: order received, credit check, approve, ship, invoice, paid. A departure board reads: 6 stops, no changes, on time, then adds: allegedly. The camera follows one real order. It loops around credit check three times, takes an express line that skips approval, drops onto an unmapped branch where it is re-typed into a spreadsheet and emailed to someone on leave, then waits nine days between invoice and paid. The camera zooms out to the route map as it actually runs, a tangle of coloured lines, and the board reads: routes found, 412. Closing line: lasagna on paper, spaghetti in production." width="800" height="800" loading="lazy">
<figcaption>One order’s real trip down the order-to-cash line, then all of them. (An illustration, not real data.)</figcaption>
</figure>

The pasta isn't my joke, or not entirely. Wil van der Aalst, the computer scientist who did more than anyone to create the field of process mining, really does sort processes into lasagna and spaghetti. Lasagna processes are structured and repeatable, like those in production, finance and procurement. Spaghetti processes have many paths and many hands, like patient care or customer service. His textbook's example of spaghetti is a hospital's diagnosis and treatment process with 619 different activities and 266 people involved.

The awkward part for business analysts is that almost every process we document claims to be lasagna.

## What process mining is

Every system that records who did what, to which case, and when, is leaving a trail. Process mining reads those trails, called event logs, and reconstructs how the work really flows.

The Process Mining Manifesto, written by an IEEE task force in 2011, describes three things you can do with an event log:

- **Discovery:** build a process model from the log alone, with no diagram to start from.
- **Conformance checking:** compare the documented process with what the log shows, and find where they differ.
- **Enhancement:** add what the log knows to the model, such as waiting times, rework and bottlenecks.

The minimum data is modest. Each event needs a case (the order, the claim, the ticket) and an activity, in the right order. Timestamps and the person or system that did the work make it far more useful.

## Why it's back on the agenda

Process mining has been around for two decades, but three things have pushed it up the list again.

First, AI. In Deloitte's Global Process Mining Survey 2025, a quarter of respondents already use AI alongside process mining, and nearly three quarters plan to. Industry commentators expect 2026 to bring more real-time monitoring instead of one-off reports, and wider use of object-centric process mining, which I'll come to below.

Second, automation pressure. Everyone wants to hand processes to bots and AI agents. Automating a process you've only seen as a workshop diagram is a reliable way to automate the workarounds along with it.

Third, sponsorship is getting harder. The same Deloitte survey found 41% of respondents citing a lack of management support as a barrier, up from 26% in 2021. Analysts who can turn a process map into a clear business case are exactly what these programmes need.

## How an analyst uses it

### 1. Start with a question, not a dashboard

One of the manifesto's principles is that extracting the log should be driven by questions. "Why do some orders take three weeks?" will get you further than "show me the process." The question decides which system, which cases and which time period you need.

### 2. Choose the case carefully

This is where analysis skills matter most. Most tools assume each event belongs to exactly one case. Real business objects don't cooperate: one invoice covers several orders, one order ships in several deliveries.

Van der Aalst calls the resulting problems convergence and divergence. His example is hiring: five vacancies and a hundred applications. Treat each application as the case, and every "open vacancy" event gets copied for each applicant, so you count a hundred openings instead of five. Treat each vacancy as the case, and the interviews of different applicants interleave, so the model shows loops that never happened.

Object-centric process mining, now standardized in a format called OCEL 2.0, keeps orders, items, invoices and deliveries as separate, linked objects instead of forcing one of them to be "the case." For ERP-style processes, ask whether your tool supports it before you trust its counts.

### 3. Read the variants, not the map

A variant is one distinct path from start to finish. The full map of a real process is the spaghetti in the animation, and nobody can read it. The variant list is far more useful: the most common path, the share of cases that follow it, and the long tail.

Start with the top five variants and ask, for each one, "is this a path we designed?" If the map is still unreadable, split the log into more uniform groups, by product, region or channel. Van der Aalst's advice for spaghetti processes is exactly that: more models, but simpler ones.

### 4. Compare it with the documented process

Conformance checking is where the as-is and the as-documented finally meet. The deviations usually fall into a few patterns, and each one points to a different kind of requirement:

| What the log shows | What it might mean | What to write |
|---|---|---|
| A step repeated, such as a second credit check | Rework: the first attempt fails or lacks data | A data-completeness rule at the first step |
| A step skipped, such as shipping before approval | A control gap, or an unofficial fast track | A control, or a formal fast-track rule |
| A step that isn't in the documented process | A workaround for something the system can't do | A requirement for it, or a policy decision |
| A long wait between two steps | A hand-off queue | A service-level target and a visible queue |

Want to try it? Here's a made-up event log: eight orders and one documented route. Name the detour each order took.

{% include detour-hunt.html inline=true %}

### 5. Treat workarounds as requirements

Every frequent deviation is one of two things: a control that isn't working, or a requirement nobody wrote down. The manual price change that happens on one order in ten isn't noise. It's a business rule living in someone's head, and it belongs in the backlog, or in a decision to stop it.

## What the log can't tell you

Event data is powerful, but it has blind spots, and an analyst's job is to know them.

- **Work outside the system.** Phone calls, hallway decisions and side spreadsheets leave no events. The log can tell you a case waited three days. It can't tell you why. Pair the data with interviews and observation.
- **Data quality.** Time zones, overnight batch updates and missing events can all invent steps or orders that didn't happen. Check a handful of cases by hand before you present anything.
- **Processes, not people.** Event logs record who did what. Use them to improve the process, not to rank individuals, and agree the approach with privacy and HR colleagues before you start.
- **There's no single true model.** The manifesto calls models maps: useful at the level of detail your question needs, and never the territory itself.

## Starting small

You don't need a platform to try this. Export three columns from one system: a case ID, an activity and a timestamp. Sort by case and time, and count how many distinct sequences you find. If the answer is "one," congratulations on your lasagna. If it's "four hundred," you've found your next workshop agenda.

Open-source tools such as PM4Py and ProM can discover a model from the same file. And if you need to draw the documented version for comparison, the [Text to Diagram](/apps/text-diagram/) tool turns a few lines of text into a clean flowchart.

## The bigger point

Process documentation describes the process we agreed on. Event logs describe the process we run. Much of a business analyst's most valuable work lives in the gap between the two, and for the first time it's something we can measure instead of guess.

When did you last compare a documented process with the data? What surprised you most?

## Sources

- IEEE Task Force on Process Mining, [Process Mining Manifesto](https://www.win.tue.nl/ieeetfpm/shared/process_mining_manifesto-small.pdf), Business Process Management Workshops, Springer, 2011
- Wil van der Aalst, [Process Mining: Data Science in Action](https://link.springer.com/978-3-662-49850-7), 2nd edition, Springer, 2016
- Wil van der Aalst, [Object-centric process mining: dealing with divergence and convergence in event data](https://www.vdaalst.rwth-aachen.de/publications/p1056.pdf), 2019
- Alessandro Berti and others, [OCEL (Object-Centric Event Log) 2.0 specification](https://arxiv.org/abs/2403.01975), 2024
- Deloitte, [Global Process Mining Survey 2025](https://www.deloitte.com/de/de/services/financial-advisory/research/global-process-mining-survey.html)
- PEX Network, [6 trends shaping process mining in 2026](https://processexcellencenetwork.com/process-mining/articles/6-trends-shaping-process-mining-in-2026)
