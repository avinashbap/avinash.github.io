# Avinash Palakurthy's blog

The source for my blog. GitHub Pages builds and publishes it automatically every time something changes on the `main` branch.

## How it's organized

| Folder or file | What it holds |
| --- | --- |
| `_posts/` | Every blog post, one Markdown file each |
| `about.md` | The About page |
| `index.html` | The home page and list of posts |
| `_layouts/`, `_includes/` | Page templates |
| `assets/css/main.css` | The design |
| `_config.yml`, `CNAME` | Site title, description, web address (avinashba.com) and LinkedIn link |

## Adding a post

Create a file in `_posts/` named `YYYY-MM-DD-short-title.md`, for example `2026-12-15-user-stories-that-developers-read.md`, starting with:

```markdown
---
title: "The post's title"
description: "One or two sentences that appear in search results and link previews."
date: 2026-12-15 10:00:00 +0530
---

The post's text, written in Markdown.
```

The post's web address comes from the short title in the file name, for example `/user-stories-that-developers-read/`. After sharing the post on LinkedIn, add `linkedin_url: <link to the LinkedIn post>` to the top section so readers can join the discussion there.

## Keeping the writing safe and portable

- Every post is a plain Markdown file. Hashnode, Ghost, WordPress, Substack and most other platforms can import Markdown, so the writing can move anywhere.
- Keep a copy of this repository on your own computer and in a cloud drive. With GitHub, your computer and a cloud drive, the posts survive the loss of any one account.
- Post addresses contain only the short title, with no dates or platform-specific parts. When the blog moves to your own domain or a new platform, keep the same addresses, or add redirects from the old ones, so links shared on LinkedIn keep working.

## Connecting your own domain

1. Buy the domain from a registrar and turn on auto-renew.
2. In this repository, go to **Settings > Pages > Custom domain**, enter the domain and save.
3. Add the DNS records GitHub shows you at your registrar, then turn on **Enforce HTTPS** once it's available.
4. Change `url` in `_config.yml` and the domain in the `CNAME` file to the new address.
