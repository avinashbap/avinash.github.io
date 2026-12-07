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
{%- assign uses_any = false -%}
{%- if uses_google_analytics or uses_goatcounter or uses_cloudflare or uses_plausible or uses_clarity or uses_adsense -%}{%- assign uses_any = true -%}{%- endif %}

This is a personal blog by {{ site.author.name }}. This page explains what happens to information when you visit it.

## What the site collects

There are no accounts, forms or comments on this site, so it never asks for your name, email address or any other personal details.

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
{% if uses_adsense -%}
- **Google AdSense** shows ads. Google and its partners may use cookies to show ads based on your visits to this and other websites. You can turn off personalized ads in [Google's Ad Settings](https://adssettings.google.com). [How Google uses information from sites that use its services](https://policies.google.com/technologies/partner-sites)
{% endif %}
{%- else -%}
## Outside services

This site doesn't use analytics, advertising or tracking cookies. If that changes, this page will list each service and what it does.
{%- endif %}

## Links to other sites

Posts link to other websites, such as LinkedIn. Those sites have their own privacy policies.

## Contact

For questions about this page, contact {{ site.author.name }} on [LinkedIn]({{ site.linkedin }}).
