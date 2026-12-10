---
title: Human in the loop
description: A design where a person reviews, approves or corrects an AI system's output before it takes effect, and those decisions feed back into the system.
date: 2026-12-08 21:08:27 +0530
related: [ai-features-around-decisions, legacy-modernization-usage-review]
see_also: [precision-and-recall, uml-sequence-diagram, decision-table]
---

In a human-in-the-loop design, the AI proposes and a person decides. The AI might rank options, draft a message or flag a risk, and someone with the context and the accountability accepts, edits or rejects it.

It matters most where mistakes are costly or hard to spot. It only works if the design makes checking realistic:

- Show the data behind each suggestion, not only the conclusion
- Put the review step inside the screen people already use
- Make rejecting a suggestion quick, and capture the reason
- Watch for rubber-stamping. If people accept every suggestion without edits, they may have stopped checking

A useful way to plan it is a ladder of how much the AI does: inform, recommend, draft, act with approval, or act and report. Teams usually start low on the ladder and move up as the evidence shows the AI can be trusted with more.
