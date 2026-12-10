---
title: "Design AI features around a decision, not a chat window"
kicker: AI in delivery
theme: blue
article: /ai-features-around-decisions/
question: "What's one decision in your team's week that AI could genuinely help with?"
---

# Design AI features around a decision, not a chat window

Why most AI features quietly stop being used, and how analysts fix it.

<div class="versus"><div class="mini mini--faded"><div class="mini__label">Chat window</div><div class="mini__bubble">Ask me anything about your orders…</div><div class="mini__bubble">Hmm, let me think…</div></div><div class="versus__arrow">→</div><div class="mini mini--decision"><div class="mini__label">Decision</div><div class="mini__q">Expedite order 1042?</div><div class="mini__why">2 days late, key customer</div><div class="mini__btns"><span class="mini__btn mini__btn--yes">Yes</span><span class="mini__btn">No</span></div></div></div>

---

## The gap

<div class="bars"><div class="bar"><div class="bar__top"><span>Organizations using AI regularly</span><span class="bar__value">~9 in 10</span></div><div class="bar__track"><div class="bar__fill" style="width:88%"></div></div></div><div class="bar bar--low"><div class="bar__top"><span>Say AI has added to EBIT</span><span class="bar__value">37%</span></div><div class="bar__track"><div class="bar__fill" style="width:37%"></div></div></div></div><p class="source">Source: McKinsey, The State of AI, 2026</p>

The gap is rarely the model. It's **where the AI sits in the work**.

---

## Start with the decision

<div class="ask">Which decision should this help someone make?</div><div class="tiles tiles--rows"><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/></svg></div><div><div class="tile__title">Who decides</div><div class="tile__text">A planner, a buyer, a support agent</div></div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div><div><div class="tile__title">How often</div><div class="tile__text">Every hour, every day, once a quarter</div></div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4"/><path d="M12 17h.01"/></svg></div><div><div class="tile__title">What a wrong call costs</div><div class="tile__text">A late shipment, a lost customer, a fine</div></div></div></div>

---

## Pick the right kind of AI

<div class="tiles"><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 12l3 3 5-6"/></svg></div><div class="tile__title">Classification</div><div class="tile__text">Will this order be late?</div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M4 16l5-5 4 3 7-8"/><path d="M16 6h4v4"/></svg></div><div class="tile__title">Forecasting</div><div class="tile__text">How much should we reorder?</div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16"/><path d="M4 12h11"/><path d="M4 18h6"/></svg></div><div class="tile__title">Ranking</div><div class="tile__text">Which order first?</div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></svg></div><div class="tile__title">Generation</div><div class="tile__text">Draft the customer email</div></div></div>

---

## Use a decision table

| Days late | Value | Customer | What happens |
|---|---|---|---|
| Under 2 | Any | Any | No action<br><span class="tag">Rule</span> |
| 2 or more | Under $500 | Standard | Default carrier<br><span class="tag">Rule</span> |
| 2 or more | $500 or more | Standard | AI suggests a carrier<br><span class="tag tag--ai">AI + person</span> |
| Any | Any | Key account | Planner decides<br><span class="tag tag--person">Person</span> |

**AI belongs only in the judgment rows.**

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

<div class="tiles tiles--rows"><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6h10"/><path d="M10 12h10"/><path d="M10 18h10"/><path d="M4 6l1.5 1.5L8 5"/><path d="M4 12l1.5 1.5L8 11"/><path d="M4 18l1.5 1.5L8 17"/></svg></div><div><div class="tile__title">An evaluation set</div><div class="tile__text">Real past cases with known answers, run every release</div></div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg></div><div><div class="tile__title">A target</div><div class="tile__text">How many flags must be right, or how big an error is OK</div></div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7"/><path d="M12 17h.01"/></svg></div><div><div class="tile__title">When it doesn’t know</div><div class="tile__text">It says so, instead of guessing</div></div></div><div class="tile"><div class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div><div><div class="tile__title">Never without approval</div><div class="tile__text">Written as clearly as any business rule</div></div></div></div>
