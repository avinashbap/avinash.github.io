---
layout: template
title: Decision table template
description: A free Excel decision table template for business analysts, with a worked example, a dropdown for rule versus judgment, and a summary sheet.
permalink: /templates/decision-table/
download: /assets/downloads/decision-table-template.xlsx
download_label: Download the template (Excel)
related: [ai-features-around-decisions]
terms: [decision-table, acceptance-criteria, human-in-the-loop]
---

A decision table writes business rules as rows: the conditions on the left, the outcome on the right. It makes gaps and overlaps easy to spot, turns every row into a test case, and shows which decisions can stay as plain rules and which need judgment.

## What's in the workbook

- **How to use**: the steps below, and a short note on hit policies
- **Example**: a finished table for deciding which late orders to expedite
- **Template**: 30 rows to fill in, with a dropdown to mark each rule as *Rule*, *AI recommends, person decides* or *Person decides*
- **Summary**: counts how many rules fall into each group

## The example, in short

| Days late | Order value | Customer | What happens | Handled by |
| --- | --- | --- | --- | --- |
| Less than 2 | Any | Any | No action | Rule |
| 2 or more | Under $500 | Standard | Expedite with the default carrier | Rule |
| 2 or more | $500 or more | Standard | Choose a carrier to expedite | AI recommends, person decides |
| Any | Any | Key account | Decide case by case | Person decides |

## How to use it

1. Rename the condition columns to fit your decision.
2. Add one row per rule. Use "Any" when a condition doesn't matter.
3. Check for gaps (a combination with no row) and overlaps (two rows that both match).
4. Review it with the business owner, then turn each row into acceptance criteria or tests.
