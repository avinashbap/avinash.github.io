---
title: "Design AI features around a decision, not a chat window"
description: "Most companies now use AI, but few see results from it. A practical guide for business analysts: match the decision to the right kind of AI, model it with a decision table and UML, and define the checks up front."
date: 2026-12-10 10:00:00 +0530
tags:
  - AI in delivery
  - Business analysis
  - Product ownership
image: /assets/images/posts/ai-features-around-decisions.png
linkedin_url: https://www.linkedin.com/feed/update/urn:li:activity:7536690699803488256/
---

Almost every business application now has an AI feature on its roadmap, and it very often starts as a chat window: ask anything about your data, and get an answer.

Teams build these quickly, demo them to applause, and then watch usage fade. The pattern shows up in the wider numbers too. In McKinsey's 2026 State of AI survey, nearly nine in ten respondents said their organizations use AI regularly in at least one business function. But only 37% said AI had contributed positively to EBIT, essentially unchanged from the year before.

The gap is rarely the model. It's where the AI sits in the work, and what it's actually for. Both are requirements questions, and business analysis already has the tools to answer them: decision tables, UML diagrams and good acceptance criteria.

Short on time? [Flip through the 9-slide summary](/assets/downloads/ai-features-around-decisions-slides.pdf) (PDF, 3 MB).

## Why AI features go unused

Three reasons come up again and again.

**It isn't where the work happens.** A separate chat window asks people to leave their task, phrase a question, copy the answer back and check it. That's more work, not less. MIT's widely debated 2025 GenAI Divide report, which found that most enterprise generative AI pilots produced no measurable return, pointed to tools that don't fit into workflows or learn from use.

**People can't tell when to trust it.** When a mistake is hard to spot, users either accept the wrong answer or stop trusting the feature after the first bad experience. Microsoft's guidance on overreliance notes that the risk rises when errors are hard to detect, and when the AI can act without giving people a chance to review.

**Nobody defined the value.** Gartner predicts that over 40% of agentic AI projects will be canceled by the end of 2027, citing escalating costs, unclear business value and inadequate risk controls. "Add AI" is not a requirement.

## Start from a decision, not a feature

The most useful question isn't "where can we add AI?" It's "which decision will this help someone make?"

For each candidate feature, write down:

- **The decision**: for example, which late orders to expedite, or how much stock to reorder
- **Who makes it today**, how often, and with what information
- **What a good decision looks like**, and what a bad one costs
- **What's slow or hard about it now**: finding the data, comparing options, writing something up

If you can't fill this in, the feature isn't ready for the backlog, however impressive the demo.

{% include before-after.html before="Add an AI chat assistant to the order screen." after="Help planners decide each morning which late orders to expedite, using delivery dates, customer priority and stock, with the reason shown for every suggestion." label_before="Feature first" label_after="Decision first" caption="The second says who decides, what they decide and what they need to see." %}

## Match the decision to the kind of AI

"AI" covers several quite different kinds of algorithm. Naming the kind early tells you what data the feature needs, what a good result looks like and how to test it.

| The question behind the decision | Kind of AI | What it gives back | How to judge it |
| --- | --- | --- | --- |
| Is this order likely to ship late? | Classification | Yes or no, or a risk score | Of the orders it flags, how many really were late, and how many late orders it missed |
| How much stock should we reorder? | Forecasting | A number, ideally with a range | How far its forecasts land from actual demand, on average |
| Which late orders should we expedite first? | Ranking | An ordered list | How often its top picks match what an experienced planner would choose |
| What should we tell the customer? | Generation, using a language model | A draft message | How often a reviewer sends it with few edits, and whether it ever states something untrue |

Data scientists call the first measure in the classification row *precision* and the second *recall*, and there's usually a trade-off between them. Flag more orders and you'll miss fewer late ones, but planners will see more false alarms. Which matters more is a business decision, so it belongs in the requirements.

Sometimes the honest answer is that the decision doesn't need AI at all. If the logic can be written down, a business rule is cheaper, easier to test and easier to explain.

## Separate the rules from the judgment

A decision table is one of the oldest tools in business analysis, standardized today as DMN, the Decision Model and Notation. Each row is a combination of conditions and the outcome that follows. It's also a fast way to work out where AI actually belongs:

| Days late | Order value | Customer | What happens |
| --- | --- | --- | --- |
| Less than 2 | Any | Any | No action (rule) |
| 2 or more | Under $500 | Standard | Expedite with the default carrier (rule) |
| 2 or more | $500 or more | Standard | AI recommends a carrier, planner decides |
| Any | Any | Key account | Planner decides, AI shows the order history |

Rows with a clear outcome stay as rules. AI only helps in the rows where people currently weigh several factors and use judgment. Filling in the table with the business usually takes an hour, and it often shrinks the AI feature to the part that actually needs it. For a head start, there's a [free decision table template](/templates/decision-table/) with a worked example.

{% include quiz.html question="Orders that are 2 or more days late and under $500 always go with the default carrier. Where does AI help in that row?" a="AI recommends a carrier for each order." b="Nowhere: the outcome is already clear, so it stays a rule." c="AI picks the carrier and reports afterwards." answer="b" why="Rows with a clear outcome stay as rules. AI helps only where people weigh several factors and use judgment." %}

Then decide how much the AI should do in those rows. A simple ladder helps:

1. **Inform**: surface the facts the person needs, in the screen they already use
2. **Recommend**: suggest an option and say why
3. **Draft**: prepare the action, such as an email or an order change, for the person to edit and confirm
4. **Act with approval**: carry out the action once a person approves it
5. **Act and report**: carry it out and tell people afterwards

Start low on the ladder wherever mistakes are expensive, and move up as the evidence comes in. Gartner's advice points the same way: use agents where decisions are needed, and rethink the workflow rather than bolting AI onto it.

## Model the flow with UML before writing stories

A short UML sequence diagram shows who does what, in what order, before anyone writes a user story. Here's the "recommend" step for late orders:

<figure>
<a href="/assets/images/posts/ai-features-around-decisions-sequence.png"><img src="/assets/images/posts/ai-features-around-decisions-sequence.png" alt="UML sequence diagram. A planner opens late orders on a screen, which asks an AI service for a ranking. The AI service returns the ranking, its reasons and the data used, and the screen shows them to the planner. If the planner agrees, they accept or edit the suggestion and the screen updates the order in the ERP, logging who approved it. If not, the planner rejects it and gives a reason. Either way, the outcome is saved as feedback. If the AI service is down, the screen shows the plain list." width="823" height="616" loading="lazy"></a>
<figcaption>A UML sequence diagram for an AI recommendation. The person stays in the loop, and every outcome feeds back.</figcaption>
</figure>

Drawing it forces the questions that otherwise surface in the middle of a sprint:

- What data does the AI need, and where does it come from?
- Where exactly does the person confirm, and what is recorded when they do?
- What happens when they disagree?
- What does the screen show when the AI service is down or slow?

Each arrow becomes a candidate story, and the alternative paths become acceptance criteria.

A UML state diagram does the same for the suggestion itself:

<figure>
<img src="/assets/images/posts/ai-features-around-decisions-states.png" alt="UML state diagram. A suggestion starts as Suggested, then becomes Accepted if approved as is, Edited if changed then approved, Rejected if declined with a reason, or Expired if no decision is made in time." width="562" height="332" loading="lazy">
<figcaption>Every state is something you can count, which is where the adoption metrics later come from.</figcaption>
</figure>

## Design for checking, not blind trust

Microsoft's guidance sets out three goals for helping people rely on AI the right amount: give them a realistic picture of what the system can do, signal when they should verify, and make verifying easy. In practice that means:

- Show the data behind an answer, not just the summary
- Say what the AI didn't look at, or couldn't find
- Put the confirm step inside the existing workflow, not in a separate tool
- Make "this is wrong" a one-click action, and capture the reason

One warning from the same guidance is easy to miss: explanations and sources can make people trust an output more, even when it's wrong. So test the design with real users. Plant a few mistakes and see whether people catch them.

## Write acceptance criteria for behavior, not just output

AI outputs vary, so classic acceptance criteria need extending. Keep the usual Given/When/Then for the workflow, for example:

> Given a ranked list of late orders, when the planner rejects a suggestion, then they must choose a reason, and the rejection is saved with the order number and the planner's name.

Alongside it, specify:

- **An evaluation set**: a few dozen real past cases with known right answers, run before every release
- **A target for the kind of AI**: for a classifier, how many of its flags must be right; for a forecast, how large an error is acceptable
- **What happens when it doesn't know**: the feature should say so, not guess
- **What it must never do without approval**, written as explicitly as any business rule

## Measure use, not demos

A demo shows what the AI can do. Usage shows whether anyone needs it. The state diagram gives you the measures:

- The share of eligible decisions where the feature was used
- How often suggestions are accepted, edited, rejected or left to expire, and why
- Time to decision, before and after
- Errors found after a suggestion was accepted

Watch the extremes. A very low acceptance rate means the feature isn't helping. A very high one, with no edits at all, may mean people have stopped checking.

## The work that stays human

McKinsey's survey found that the small group of AI high performers was far more likely to have fundamentally redesigned workflows: nearly three-quarters of them, compared with about a quarter of everyone else. Redesigning a workflow is analysis work: a decision table to separate rules from judgment, a diagram to show where people and AI meet, and acceptance criteria that say what good looks like.

AI makes features faster to build. That makes the thinking about which ones deserve to exist, and how people will use them, more valuable, not less.

What's one decision in your team's week that AI could genuinely help with?

## Sources

- McKinsey, [The state of AI in 2026: On the road to ROI](https://www.mckinsey.com/capabilities/quantumblack/our-insights/the-state-of-ai) (August 2026)
- Gartner, [Gartner Predicts Over 40% of Agentic AI Projects Will Be Canceled by End of 2027](https://www.gartner.com/en/newsroom/press-releases/2025-06-25-gartner-predicts-over-40-percent-of-agentic-ai-projects-will-be-canceled-by-end-of-2027) (June 2025), with analyst comments reported by [SD Times](https://sdtimes.com/agentic-ai/gartner-more-than-40-of-agentic-ai-projects-will-be-canceled-in-next-few-years/)
- The Register, [GenAI FOMO has spurred businesses to light nearly $40 billion on fire](https://www.theregister.com/2025/08/18/generative_ai_zero_return_95_percent) (August 2025), on MIT NANDA's report The GenAI Divide: State of AI in Business 2025
- Microsoft, [Overreliance on AI](https://learn.microsoft.com/en-us/ai/playbook/technology-guidance/overreliance-on-ai/overreliance-on-ai)
- Object Management Group, [Unified Modeling Language (UML)](https://www.omg.org/spec/UML/) and [Decision Model and Notation (DMN)](https://www.omg.org/spec/DMN/) specifications
