---
layout: page
title: Privacy
description: What information this site collects, and which outside services it uses.
permalink: /privacy/
---

{%- assign a = site.analytics -%}
{%- assign uses_google_analytics = false -%}{%- if a.google and a.google != "" -%}{%- assign uses_google_analytics = true -%}{%- endif -%}
{%- assign uses_goatcounter = false -%}{%- if a.goatcounter and a.goatcounter != "" -%}{%- assign uses_goatcounter = true -%}{%- endif -%}
{%- assign uses_cloudflare = false -%}{%- if a.cloudflare and a.cloudflare != "" -%}{%- assign uses_cloudflare = true -%}{%- endif -%}
{%- assign uses_plausible = false -%}{%- if a.plausible and a.plausible != "" -%}{%- assign uses_plausible = true -%}{%- endif -%}
{%- assign uses_clarity = false -%}{%- if a.microsoft_clarity and a.microsoft_clarity != "" -%}{%- assign uses_clarity = true -%}{%- endif -%}
{%- assign uses_adsense = false -%}{%- if site.ads.adsense_client and site.ads.adsense_client != "" -%}{%- assign uses_adsense = true -%}{%- endif -%}
{%- assign uses_comments = false -%}{%- if site.comments.giscus_repo_id and site.comments.giscus_repo_id != "" and site.comments.giscus_category_id and site.comments.giscus_category_id != "" -%}{%- assign uses_comments = true -%}{%- endif -%}
{%- assign uses_newsletter = false -%}{%- if site.newsletter.provider and site.newsletter.provider != "" and site.newsletter.username and site.newsletter.username != "" -%}{%- assign uses_newsletter = true -%}{%- endif -%}
{%- assign uses_any = false -%}
{%- if uses_google_analytics or uses_goatcounter or uses_cloudflare or uses_plausible or uses_clarity or uses_adsense or uses_comments or uses_newsletter -%}{%- assign uses_any = true -%}{%- endif %}

This is a personal blog by {{ site.author.name }}. This page explains what happens to information when you visit it.

## What the site collects

{% if uses_comments or uses_newsletter -%}
The site doesn't have its own accounts. It only asks for personal details if you choose to{% if uses_newsletter %} subscribe to the newsletter (your email address){% endif %}{% if uses_comments and uses_newsletter %} or{% endif %}{% if uses_comments %} leave a comment (through your GitHub account){% endif %}. Those are handled by the services listed below.
{%- else -%}
There are no accounts, forms or comments on this site, so it never asks for your name, email address or any other personal details.
{%- endif %}

The site is hosted on GitHub Pages. Like most web hosts, GitHub keeps technical server logs, such as IP addresses, for security. See [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

{% if uses_any -%}
## Outside services this site uses

{% if uses_google_analytics -%}
- **Google Analytics** counts visits and shows which pages are read. It uses cookies. [Google's privacy policy](https://policies.google.com/privacy)
{% endif -%}
{% if uses_goatcounter -%}
- **GoatCounter** counts visits without cookies and without tracking you across sites. [GoatCounter's privacy policy](https://www.goatcounter.com/help/privacy)
{% endif -%}
{% if uses_cloudflare -%}
- **Cloudflare Web Analytics** counts visits without cookies. [Cloudflare's privacy policy](https://www.cloudflare.com/privacypolicy/)
{% endif -%}
{% if uses_plausible -%}
- **Plausible Analytics** counts visits without cookies or personal data. [Plausible's data policy](https://plausible.io/data-policy)
{% endif -%}
{% if uses_clarity -%}
- **Microsoft Clarity** records how pages are used, such as clicks and scrolling, to improve the site. It uses cookies. [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement)
{% endif -%}
{% if uses_comments -%}
- **giscus** shows comments, which are stored as GitHub Discussions. To comment you sign in with GitHub, and your comment is public on GitHub. [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
{% endif -%}
{% if uses_newsletter and site.newsletter.provider == "buttondown" -%}
- **Buttondown** stores the email addresses of newsletter subscribers and sends the emails. You can unsubscribe from any email. [Buttondown's privacy policy](https://buttondown.com/legal/privacy)
{% endif -%}
{% if uses_newsletter and site.newsletter.provider == "substack" -%}
- **Substack** stores the email addresses of newsletter subscribers and sends the emails. You can unsubscribe from any email. [Substack's privacy policy](https://substack.com/privacy)
{% endif -%}
{% if uses_adsense -%}
- **Google AdSense** shows ads. Google and its partners may use cookies to show ads based on your visits to this and other websites. You can turn off personalized ads in [Google's Ad Settings](https://adssettings.google.com). [How Google uses information from sites that use its services](https://policies.google.com/technologies/partner-sites)
{% endif %}
{%- else -%}
## Outside services

This site doesn't use analytics, advertising or tracking cookies. If that changes, this page will list each service and what it does.
{%- endif %}

## Advertising and cookies

{% if uses_adsense -%}
Some pages show ads from Google AdSense, which pays for the time that goes into the articles and tools.

- Google and its partners use cookies to show ads, to measure how ads perform, and to limit how often you see the same ad. Ads can be based on your visits to this and other websites.
- If you're in the European Economic Area, the UK or Switzerland, you're asked for your consent before any of these cookies are used, and you can change your choice at any time through the "Privacy and cookie settings" link that appears on the page.
- You can turn off personalized ads in [Google's Ad Settings](https://adssettings.google.com), or opt out of many ad networks at [aboutads.info](https://www.aboutads.info/choices/) and, in Europe, [youronlinechoices.eu](https://www.youronlinechoices.eu/).
- [How Google uses information from sites that use its services](https://policies.google.com/technologies/partner-sites)
{%- else -%}
The site doesn't show ads at the moment. If ads are added, they'll come from Google AdSense, this section will explain the cookies they use, and visitors in Europe and the UK will be asked for their consent first.
{%- endif %}

Ads never appear on the free tools, which run entirely in your browser.

## The free tools

The [free tools]({{ '/tools/' | relative_url }}) run in your browser and don't send what you type anywhere. Most of them save your work in your browser's own storage on your device, so it's still there next time. Nothing in that storage reaches this site or anyone else, and "Start over" in each tool clears it.

## Your work in the tools

- **It stays in this browser.** Your work is saved on this device, in this browser only. There's no account and no upload, and this site never sees it. [My workspace]({{ '/apps/workspace/' | relative_url }}) shows everything that's saved.
- **Projects** only group your work in this browser. Deleting a project, or clearing "My work", removes that work from the browser.
- **Files you download**, such as a project file or "Download everything", are copies of your work. They go where you save them, and only leave your computer if you send them to someone.
- **Share links** carry a copy of one tool's work inside the link itself. Anyone who has the link can open it and see everything in it, and the link is kept wherever you paste it, such as an email or a chat. The work sits after the "#" in the link, which browsers don't send to this site.
- **Comments files** hold the comments on a project, with the names people typed, so you can send them back to the person who shared the project.

## Links to other sites

Posts link to other websites, such as LinkedIn. Those sites have their own privacy policies.

## Contact

For questions about this page, see the [contact page]({{ '/contact/' | relative_url }}).
