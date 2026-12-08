# LinkedIn carousels

Each `.md` file here becomes a PDF of 1080 × 1350 slides in the site's index-card style. Upload the PDF to LinkedIn as a **document** post. Jekyll ignores this folder, so nothing here appears on the website.

```powershell
cd tools
npm install
node carousel.mjs ../_carousels/decision-bottleneck.md --png
```

The PDF (and, with `--png`, one picture per slide for checking) lands in `_carousels/out/`, which git ignores.

## File format

```markdown
---
title: "Shown as the PDF's title"
kicker: Business analysis          # top-right label on the first slide
article: /why-our-ba-backlog-kept-growing/   # the closing slide links here
article_title: "The article's full title"    # optional, defaults to title
question: "A question for readers, on the closing slide"
---

# The cover title

A one- or two-sentence subtitle.

---

## Slide heading

Slide text. **Bold text** gets a highlighter mark. Lists work too.

---

## Next slide
```

- The first slide is the cover. Every `---` line starts a new slide.
- A closing slide with the article link, a follow line and the question is added automatically.
- Aim for 6–10 slides and under about 40 words a slide. If text doesn't fit, the slide shrinks it a little; if it still doesn't fit, the script warns you.
