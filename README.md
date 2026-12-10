# Avinash Palakurthy's blog

The source for [avinashba.com](https://avinashba.com). GitHub Pages builds and publishes it automatically every time something changes on the `main` branch.

## How it's organized

| Folder or file | What it holds |
| --- | --- |
| `_posts/` | Every blog post, one Markdown file each |
| `about.md`, `privacy.md`, `topics.html` | The About, Privacy and Topics pages |
| `start-here.html` | The Start here guide: articles grouped by theme (each post's first tag), plus links to the tools |
| `_glossary/` | One Markdown file per glossary term, published at `/glossary/term-name/` |
| `glossary.html` | The glossary index |
| `templates.md`, `templates/` | The free templates pages. The files themselves are in `assets/downloads/` |
| `.github/workflows/indexnow.yml` | Tells Bing and other IndexNow search engines about the site's pages after every publish |
| `index.html` | The home page: three featured tools, the list of posts and the newsletter signup |
| `free-tools.html`, `_data/tools.yml` | The Tools page at `/tools/`, and the list of tools it shows (also used by the home page, search and the "Try it with a free tool" boxes) |
| `apps/` | The free tools themselves, one folder each, served at `/apps/<name>/`. Each has its own README and tests. `apps/shared/tools.css` gives them the site's fonts and colours |
| `search.html`, `assets/js/search.js` | Site search at `/search/`. It runs in the browser over a list Jekyll writes at build time |
| `_layouts/`, `_includes/` | Page templates |
| `assets/css/main.css` | The design |
| `assets/images/` | Link-preview pictures and site icons |
| `_config.yml`, `CNAME` | Site settings, web address (avinashba.com), and the search, analytics and ads settings |
| `_carousels/` | LinkedIn carousel sources (not published on the site) |
| `tools/` | Helpers that run on your computer: carousels, share cards, local preview (not published) |
| `.github/` | The workflow that publishes scheduled posts on time |

## Adding a post

Create a file in `_posts/` named `YYYY-MM-DD-short-title.md`, for example `2026-12-15-user-stories-that-developers-read.md`, starting with:

```markdown
---
title: "The post's title"
description: "One or two sentences that appear in search results and link previews."
date: 2026-12-15 10:00:00 +0530
tags:
  - Business analysis
  - Product ownership
---

The post's text, written in Markdown.
```

The post's web address comes from the short title in the file name, for example `/user-stories-that-developers-read/`.

Optional lines for the top section (the first tag decides which section of the Start here page the post appears in):

| Line | What it does |
| --- | --- |
| `image: /assets/images/posts/short-title.png` | The picture shown when the post is shared. Without it, the site's default picture is used. |
| `linkedin_url: https://www.linkedin.com/posts/...` | Adds a "Join the discussion on LinkedIn" link to the end of the post. |
| `last_modified_at: 2027-01-10 10:00:00 +0530` | Tells readers and search engines the post was updated. |
| `canonical_url: https://avinashba.com/short-title/` | Use when copying a post to Medium, Hashnode or LinkedIn articles, so search engines credit this site as the original. |

## Adding a glossary term

Create `_glossary/term-name.md`:

```markdown
---
title: "Term name"
description: "One sentence that defines it."
date: 2026-12-20 10:00:00 +0530
related: [post-slug, another-post-slug]
see_also: [other-term, another-term]
---

A few short paragraphs explaining the term.
```

Set `date` to the day you add the term. Without it, Jekyll dates the term with the time of each build, and search engines would read every publish as a new version. When you change a term's text later, add `last_modified_at:` with that day's date and time.

## Adding a tool

1. Put the tool in `apps/<name>/` with its own `index.html`, and add it to `_data/tools.yml` (the comments there explain each field).
2. List the glossary terms and templates it belongs with under `pages:`. Those pages then show a "Try it with a free tool" box.
3. In `tools/`, run `node tool-cards.mjs` to make its link-preview picture and small home-page picture, then `node apps-chrome.mjs` to write the shared bar, feedback box, "More free tools" list and sharing details into every tool page.

## Publishing on a set date and time

Give the post its real publish date and time, for example `date: 2026-12-10 10:00:00 +0530`, and push it whenever it's ready. Jekyll leaves out posts whose date is still in the future, so the post stays hidden until then.

The **Publish scheduled posts** workflow (`.github/workflows/publish-scheduled-posts.yml`) checks every 15 minutes. Once a post's time has passed and the post isn't live yet, it asks GitHub Pages to rebuild the site and checks that the page loads. If the page still isn't live 15 minutes later, the run fails and GitHub emails you. When nothing is due, it does nothing. Expect a post to appear within about 15 to 30 minutes of its time, because GitHub sometimes starts scheduled runs late.

To publish right away, open **Actions > Publish scheduled posts > Run workflow**.

## Tools for LinkedIn

These run on your own computer and need [Node.js](https://nodejs.org) and Chrome or Edge. Run `npm install` once in the `tools` folder.

| Command, run in `tools/` | What it makes |
| --- | --- |
| `node carousel.mjs ../_carousels/<name>.md --png` | A LinkedIn carousel: a PDF of 1080 × 1350 index-card slides, in `_carousels/out/`. Upload it to LinkedIn as a document post. See `_carousels/README.md` for the format. |
| `node share-card.mjs` | The 1200 × 630 link-preview picture for every post that doesn't have one yet, in `assets/images/posts/`, and the matching `image:` line in the post. Add `--force` to remake them all, or `--title "Any title" --out card.png` for a one-off card. |
| `node tool-cards.mjs` | The 1200 × 630 link-preview picture for every tool in `_data/tools.yml` that doesn't have one yet, in `assets/images/tools/share/`, plus a small WebP copy of each tool's screenshot for the home page. Add `--force` to remake them. |
| `node apps-chrome.mjs` | Updates the shared parts of every tool page from `_data/tools.yml`. Run it after adding or renaming a tool. |

Every article ends with an author box and three LinkedIn buttons: **Join the discussion** (when the post has a `linkedin_url`), **Follow me** and **Share**. Add a photo to the author box by setting `author_photo` in `_config.yml`.

## Settings you can switch on

Everything below lives in `_config.yml` and is off until you paste in an ID. Nothing loads on the site for a service whose value is empty, and the Privacy page lists only the services that are switched on.

| Setting | What it's for | Where to get the value |
| --- | --- | --- |
| `verification.google` | Proves you own the site in Google Search Console, so you can see search traffic and submit the sitemap | Search Console, "HTML tag" method, the `content` value |
| `verification.bing` | Same for Bing Webmaster Tools (also feeds DuckDuckGo and Yahoo) | Bing Webmaster Tools, "HTML Meta Tag" method |
| `verification.yandex`, `verification.pinterest` | Same for Yandex and Pinterest | Each service's meta-tag method |
| `analytics.google` | Google Analytics 4 visitor statistics (uses cookies) | GA4 measurement ID, like `G-ABC123XYZ` |
| `analytics.goatcounter` | Simple, free statistics with no cookies | Your GoatCounter code |
| `analytics.cloudflare` | Free statistics with no cookies | Cloudflare Web Analytics token |
| `analytics.plausible` | Paid statistics with no cookies | Your site name in Plausible |
| `analytics.microsoft_clarity` | Heatmaps and session recordings | Clarity project ID |
| `ads.adsense_client` | Google AdSense ads (Auto ads) and the `ads.txt` file AdSense requires | AdSense publisher ID, like `ca-pub-1234567890123456` |
| `ads.article_slot` | One ad after each article, in addition to Auto ads | An AdSense ad unit ID |
| `ads.ads_txt_extra` | Extra `ads.txt` lines from other ad networks | The network's instructions |
| `subscribe_url` | Adds a "Subscribe" link to the footer | Your newsletter page |
| `newsletter.provider`, `newsletter.username` | Shows an email signup form after each article and on Start here | `buttondown` or `substack`, and your username there |
| `comments.giscus_repo_id`, `comments.giscus_category_id` | Comments under each article, stored as GitHub Discussions | https://giscus.app, after turning on Discussions and installing the giscus app |

If you turn on Google Analytics, Clarity or AdSense and get visitors from Europe or the UK, those services expect a cookie-consent message. AdSense provides one in its Privacy & messaging settings.

## Built in already

- A "Read next" list at the end of every article, picking the posts that share the most topics
- A glossary, where each term can list the articles it appears in (`related:` with post slugs) and related terms (`see_also:`)
- Free templates with download pages
- Free browser tools in `apps/`, listed on `/tools/` and on the home page, and linked from the glossary terms and templates they belong with
- Site search at `/search/`, from the magnifier in the header

- Search and sharing details on every page: titles, descriptions, canonical addresses, Open Graph and X link previews, and structured data describing each article and its author
- `sitemap.xml` for search engines and `robots.txt` pointing to it
- `feed.xml`, an RSS feed for readers and other platforms
- `llms.txt`, a plain-text summary of the site for AI assistants
- Link-preview pictures, app icons and a web app manifest
- Topic pages built from each post's `tags`

## Keeping the writing safe and portable

- Every post is a plain Markdown file. Hashnode, Ghost, WordPress, Substack and most other platforms can import Markdown, so the writing can move anywhere.
- Keep a copy of this repository on your own computer and in a cloud drive. With GitHub, your computer and a cloud drive, the posts survive the loss of any one account.
- Post addresses contain only the short title, with no dates or platform-specific parts. If the blog moves to a new platform, keep the same addresses on avinashba.com, so links shared on LinkedIn keep working.

## The domain

avinashba.com is registered at Porkbun. Keep auto-renew on there, because losing the domain would break every shared link. Its DNS points to GitHub Pages: four A records (185.199.108.153 to 185.199.111.153), four AAAA records (2606:50c0:8000::153 to 2606:50c0:8003::153), and `www` pointing to `avinashbap.github.io`. If the domain ever changes, update `url` in `_config.yml`, the `CNAME` file, and **Settings > Pages > Custom domain**.
