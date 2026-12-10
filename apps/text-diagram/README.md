# Text to Diagram

Type a few lines and get a clean flowchart, sequence diagram or state diagram, privately, in your browser.

Write a few plain lines like these:

```
Customer -> Shop: Place order
Shop --> Customer: Order confirmed
```

and Text to Diagram draws the picture as you type:

- **Sequence diagrams** show who sends which message to whom, in time order: participants and stick-figure actors, calls and replies, messages to yourself, numbered messages, notes, and `alt`, `opt`, `loop`, `par`, `critical` and `break` blocks.
- **State diagrams** show the stages something moves through and the events that move it on: a start dot, states, labeled transitions, loops back to earlier states, and an end dot.
- **Flowcharts** show the steps of a process: start and end shapes, steps, yes/no decisions as diamonds with their labels on the arrows, loops back, and swimlanes for each role or team.
- **Copy as Mermaid** puts the diagram on the clipboard as Mermaid text, for any of the three kinds, to paste into a wiki, a pull request or another tool that draws Mermaid.
- **Downloads** as SVG, which stays sharp at any size and opens in most drawing, slide and word-processing apps, or as PNG (made by [`../shared/image.js`](../shared/README.md) from the diagram on screen, at twice the size). **Copy image** puts the PNG on the clipboard; a browser that won't copy images is told to use Download PNG.

## Your data never leaves your computer

Text to Diagram is one static web page with no server behind it. Your text is read, and the diagram drawn, by JavaScript in your own browser tab.

You don't have to take that on trust:

- The page sets a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make, so even a bug couldn't send your text anywhere. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. The parser, the layout and the SVG drawing are all in `src/`, and what you read there is exactly what runs.
- It works offline. Download this repository, open `apps/text-diagram/index.html` in a browser, and switch off your Wi-Fi.
- Share links keep a copy of the diagram inside the link, after the `#`. Browsers never send that part to a server. Anyone with the link can see everything in it.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. It never leaves your computer. On a shared computer, press Start over when you're done.

## What it understands

One statement per line. Names can contain spaces, and capital letters don't matter. A line that starts with `#` or `%%` is a comment.

| Write | To get |
| --- | --- |
| `A -> B: text` | A call: a solid arrow with a filled head |
| `A --> B: text` | A reply: a dashed arrow with an open head |
| `A -> A: text` | A message to yourself, drawn as a loop |
| `participant Name`, `actor Name` | A participant box or a stick figure, in the order you declare them. Otherwise participants appear in the order they are first named. |
| `participant "Long name" as P` | A long name with a short alias. Without quotes, Mermaid's order is used: `participant A as Alice` is the id A, shown as Alice. |
| `note over A: text`, `note over A, B: text` | A note over one participant, or spanning several |
| `note left of A: text`, `note right of A: text` | A note beside a participant |
| `alt condition` ... `else other` ... `end` | Choices. `opt condition` ... `end` is something that may not happen, `loop condition` ... `end` something that repeats. Blocks can nest. |
| `par first` ... `and second` ... `end` | Things that happen at the same time. `critical action` ... `option other` ... `end` and `break condition` ... `end` work too. |
| `autonumber` | Numbers the messages after it. `autonumber 10` starts at 10; `autonumber off` stops. |
| `title Text` | A title above the diagram |
| `state diagram` as the first line, or any use of `[*]` | A state diagram |
| `[*] -> Draft`, `Approved -> [*]` | The start dot and the end dot |
| `Draft -> Submitted: submit` | A transition, labeled with the event that causes it |
| `state "Waiting for approval" as Waiting` | A long state name with a short alias |
| `direction top-to-bottom` | State diagrams run left to right unless you say otherwise |
| `flowchart` as the first line, or a first line that is a `lane` or `start:`, `step:` or `decision:` | A flowchart, top to bottom. `flowchart LR` or `direction left-to-right` turns it. |
| `start: text`, `step: text`, `decision: text`, `end: text` | A start pill, a step box, a decision diamond, an end pill. Each joins on to the shape before it. A line of plain words is a step; `start` and `end` on their own say Start and End. |
| `yes -> step: text`, `no -> end: text` | A branch from the decision above, with its label on the arrow. Any words can be the label. A branch belongs to the nearest decision above it with less indent. |
| `no -> Check the order date` | A branch back to a shape already written: a loop |
| `Shape A -> step: Shape B` | Joins a shape already written to another, new or old |
| `lane Warehouse` | A swimlane: the shapes written after it go in it. Shapes before the first lane go in the first lane. |

Type `\n` in any label to start a new line; long labels also wrap by themselves. `->>` and `-->>` work as well as `->` and `-->`, so text written for other text-to-diagram tools mostly works. Mermaid's `sequenceDiagram` and `stateDiagram-v2` headers, a front-matter title, PlantUML's `@startuml` and `@enduml`, and Markdown code fences are read without a word. Lines that only style a diagram, such as `activate`, `deactivate`, `rect` and `box`, are skipped and listed, and the rest is drawn. Mistakes are listed with their line numbers, and the last diagram without mistakes stays on screen while you fix them.

After a decision's branches, the next shape joins on to every branch that is still open (not an end, and not a loop back), so branches meet again.

State diagrams and flowcharts are laid out in layers, by each shape's longest distance from the start. Arrows that go back to an earlier state are drawn as curves, and every label gets its own space, so labels, states and arrows don't sit on top of each other. In a flowchart a branch's label sits on its arrow just after the decision, and swimlanes are laid out one by one and then put side by side, so nothing in one lane can overlap another.

## Use it

- Online: https://avinashba.com/apps/text-diagram/
- Offline: download the repository (Code, then Download ZIP) and open `apps/text-diagram/index.html`.
- The first time you open it, it shows the online order sample, so you can see how it works. Start over clears it. After that, it opens with the diagram you had last time, saved in this browser under `avinashba.text-diagram.v1`.
- A sample or share link in the address always wins over saved work, and opening one doesn't replace your saved diagram until you edit. While it shows, Back to my work brings your diagram back. Your first edit makes it your work; the diagram saved before is copied to `avinashba.text-diagram.v1.backup`, and Undo brings it back.
- Undo takes back Start over, loading a sample or an example, starting from a template, and Back to my work. Inside the text box, Ctrl+Z is the browser's own undo, as usual.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=online-order`. The ids are in [`src/samples.js`](src/samples.js). The samples are an online order, a leave request, an expense claim approval, a library loan and a flowchart with swimlanes for returning an item (`#sample=return-request`).
- **Start from a template**, at the bottom of Try a sample, has a sequence diagram skeleton, a state diagram skeleton and a flowchart skeleton. Unlike a sample, a template is your own work straight away: it's saved, the example note goes, and Undo brings back what you had.
- Links made by the Copy link button this page used to have still open: `#t=` followed by the text in base64url, or `#z=` for longer text, compressed with the browser's built-in `CompressionStream` ([`src/share.js`](src/share.js)). They show like a sample, unsaved, until you change the diagram. Share in the project bar makes the links now.

## Projects, sharing and comments

The bar at the top of the page (from [`../shared/workspace.js`](../shared/README.md)) groups your work into projects and adds sharing and comments. The page only tells it a few things:

- **Projects.** The diagram is saved under the key for the project chosen in the bar: `avinashba.text-diagram.v1` for "My work", the key every earlier version used, so nothing moves, and `avinashba.text-diagram.v1.<project id>` for the others. A new project starts with the example. After each save the bar notes the diagram's title and a count such as "Sequence diagram: 4 participants, 9 messages" for My workspace.
- **Share** puts a copy of the saved diagram in a link (`#share=…`). Opening it shows the diagram like a sample, with "This is a shared copy. It isn't saved until you change it."; the bar offers Save as a new project or Replace. A share link wins over a sample link, which wins over saved work, which wins over the first-visit example. Sharing is off while a sample or a shared copy is on screen.
- **Comments** can be about the whole diagram or about one participant, actor or state, one message or transition, or a flowchart's lane, shape or arrow. Go to puts the cursor on its line.
- **The project pack** on My workspace calls `TextDiagram.pack(saved)` (in [`src/storage.js`](src/storage.js)): a sentence about the diagram, its participants or states (a flowchart's lanes and shapes), the diagram text, and the picture as a standalone SVG.
- Saved data that can't be read (not JSON, another version, or text over 200,000 characters) is removed, and the tool starts empty with a note saying so instead of showing the example.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

The server listens on port 4307; pass another port as an argument if you need to.

| File | What it does |
| --- | --- |
| `src/parse.js` | Reads the text into a sequence diagram, a state diagram or a flowchart, with clear errors and line numbers |
| `src/layout.js` | Works out every position, size and path. It is pure (no DOM), so the tests can check that nothing overlaps. |
| `src/render.js` | Turns a layout into SVG: as a file, with all text escaped, or as elements on the page. `toMermaid(diagram)` writes the Mermaid text for Copy as Mermaid. |
| `src/share.js` | Packs the text into an older-style share link and unpacks it again, so those links keep opening |
| `src/samples.js` | Made-up samples, and the three templates |
| `src/storage.js` | Saves your work in this browser, reads it back, and decides what the page shows when it opens. Also what the project bar and the project pack need: the summary, the items to comment on, and `pack()` |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because the diagram text may come from someone else's link. |
| `test/*.test.js` | Tests for the parser (flowcharts too), layout (flowcharts: nothing overlaps, arrows start and end on the outlines, lanes side by side), SVG, Copy as Mermaid for each kind, share links, saved work, the expense claim sample and templates (`templates.test.js`), and the project bar's side: the key, the note after a save, items, share links and the project pack (`workspace.test.js`) |

Contributions are welcome, especially ideas for keeping the text format small and forgiving, and layouts that look wrong. Please include the diagram text that shows the problem.

The samples (an online shop, a leave request, an expense claim, a library loan and Fernbrook Outdoor's returns) are made up. Any resemblance to real companies, people or processes is a coincidence.

## License

[MIT](LICENSE)
