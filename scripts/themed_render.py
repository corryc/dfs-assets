#!/usr/bin/env python3
"""Generic new-theme page renderer.

Content schema (themed/<slug>.json):
  slug, title, meta, h1, badge, sub, breadcrumb_name, keywords, breadcrumb_mid (optional),
  sections: [{h2, paras:[...], bullets:[...], callout:"..."}],
  faqs: [{q, a}], closing_h2 (optional), published_iso (optional), article_section (optional)

Renders the light editorial theme used by the homepage, guides hub and calculators.
"""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_sandbox_calcs import SITE, FAQ_SCRIPT, esc, LOGO  # noqa: E402
from build_sandbox_site import (  # noqa: E402
    THEME_CSS, NAV_CSS, header_html, footer_html, band_html, form_html, MENU_SCRIPT_NAV,
)


def build_schema(c):
    slug = c["slug"]
    url = f"{SITE}/{slug}"
    faqs = [{"@type": "Question", "name": q["q"],
             "acceptedAnswer": {"@type": "Answer", "text": __import__("re").sub(r"<[^>]+>", "", " ".join(q["a"]) if isinstance(q["a"], list) else q["a"])}}
            for q in c.get("faqs", [])]
    crumbs = [{"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"}]
    for i, (name, path) in enumerate(c.get("breadcrumb_mid", []), start=2):
        crumbs.append({"@type": "ListItem", "position": i, "name": name, "item": SITE + path})
    crumbs.append({"@type": "ListItem", "position": len(crumbs) + 1,
                   "name": c.get("breadcrumb_name", c["h1"]), "item": url})
    org = {"@type": "Organization", "name": "Digital Finance Solutions", "url": SITE}
    graph = [
        {"@type": "Article", "headline": c["h1"], "description": c["meta"],
         "author": org,
         "publisher": dict(org, logo={"@type": "ImageObject", "url": SITE + "/dfs-logo.png"}),
         "mainEntityOfPage": {"@type": "WebPage", "@id": url},
         "articleSection": c.get("article_section", "Guides"),
         "keywords": ", ".join(c.get("keywords", []))},
        {"@type": "BreadcrumbList", "itemListElement": crumbs},
    ]
    if faqs:
        graph.insert(1, {"@type": "FAQPage", "mainEntity": faqs})
    return json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=2)



def live_header(active=""):
    def a(href, label):
        on = " on" if href.strip("/") == active else ""
        return f'<a class="{on}" href="{href}">{label}</a>'
    return f"""<div class="wrap">
  <div class="pillnav">
    <a class="logo" href="/" aria-label="Digital Finance Solutions home"><img src="{LOGO}" alt="Digital Finance Solutions" width="38" height="38"><span>Digital Finance Solutions<small>Mortgage brokers, Australia-wide</small></span></a>
    <nav class="nav" aria-label="Primary">
      <div class="has-menu">
        <button class="nav-btn" type="button" aria-expanded="false" aria-controls="loans-menu">Home loans <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <div class="dd" id="loans-menu" hidden>
          <span class="dd-label">Home loan options</span>
          <a href="/refinance">Refinance<small>Review your current loan</small></a>
          <a href="/expert-mortgage-brokers">Buying a home<small>Home loans for a purchase</small></a>
          <a href="/first-home-buyer-guarantee-melbourne">First home buyers<small>Schemes, deposits and steps</small></a>
          <a href="/self-employed-home-loan-eastern-suburbs">Self-employed and tradies<small>Business owners and sole traders</small></a>
          <a href="/home-loans-for-doctors">Doctors and medical<small>Loans for medical professionals</small></a>
          <a href="/debt-consolidation">Debt consolidation<small>One loan, simpler repayments</small></a>
        </div>
      </div>
      {a("/calculators","Calculators")}{a("/guides","Guides")}{a("/suburbs","Suburbs")}{a("/about-us","About")}
    </nav>
    <div class="hdr-right">
      <button class="menu" aria-label="Open menu" aria-expanded="false" aria-controls="mm"><span></span><span></span><span></span></button>
    </div>
  </div>
  <nav class="mm" id="mm" hidden>
    <span class="mm-label">Home loans</span>
    <a class="mm-sub" href="/refinance">Refinance</a>
    <a class="mm-sub" href="/expert-mortgage-brokers">Buying a home</a>
    <a class="mm-sub" href="/first-home-buyer-guarantee-melbourne">First home buyers</a>
    <a class="mm-sub" href="/self-employed-home-loan-eastern-suburbs">Self-employed and tradies</a>
    <a class="mm-sub" href="/home-loans-for-doctors">Doctors and medical</a>
    <a class="mm-sub" href="/debt-consolidation">Debt consolidation</a>
    <a href="/calculators">Calculators</a><a href="/guides">Guides</a><a href="/suburbs">Suburbs</a><a href="/about-us">About</a>
  </nav>
</div>"""


def live_footer():
    from build_sandbox_calcs import ACL, DISC, PHONE_PRETTY
    return f"""<footer><div class="wrap">
  <strong style="color:var(--tx)">Digital Finance Solutions</strong> &middot; {PHONE_PRETTY}
  <p>{ACL}</p>
  <p>{DISC}</p>
</div></footer>"""


def live_form(slug):
    from build_sandbox_calcs import ACL, DISC
    return f"""<section class="form-section" id="enquiry-form">
    <h2>Tell us a bit about your situation</h2>
    <p>Fill in your details and we can call you back with a plain answer.</p>
    <form name="{slug}-enquiry" method="POST" data-netlify="true" netlify-honeypot="bot-field" action="/thank-you">
      <input type="hidden" name="form-name" value="{slug}-enquiry">
      <p style="display:none"><label><input name="bot-field"></label></p>
      <div class="form-grid">
        <div class="dfs-field"><label for="f-first">First name</label><input id="f-first" type="text" name="first_name" placeholder="Jane" required></div>
        <div class="dfs-field"><label for="f-last">Last name</label><input id="f-last" type="text" name="last_name" placeholder="Smith" required></div>
        <div class="dfs-field"><label for="f-phone">Phone</label><input id="f-phone" type="tel" name="phone" placeholder="04XX XXX XXX" required></div>
        <div class="dfs-field"><label for="f-email">Email</label><input id="f-email" type="email" name="email" placeholder="jane@email.com" required></div>
        <div class="dfs-field"><label for="f-reason">Reason for call</label><select id="f-reason" name="enquiry_type" required><option value="" disabled selected>Select one...</option><option>Home loan - buying</option><option>Refinancing</option><option>Investment property</option><option>First home buyer</option><option>Other</option></select></div>
        <div class="dfs-field"><label for="f-more">Anything else? (optional)</label><input id="f-more" type="text" name="message" placeholder="Rough loan amount, timeline, anything useful..."></div>
      </div>
      <button type="submit" class="dfs-form-submit">Send enquiry &rarr;</button>
      <p class="dfs-form-note">By submitting you agree to be contacted by Digital Finance Solutions. We do not share your details.</p>
    </form>
  </section>"""


def live_band():
    from build_sandbox_calcs import PHONE_PRETTY
    return f"""  <div class="band">
    <div><h2>Ready for a straight answer?</h2><p>We are a mortgage broker based in Melbourne, working with borrowers across Australia. Lenders from our panel, compared, with no obligation. Or call <span class="tel">{PHONE_PRETTY}</span>.</p><p class="band-note">No obligation. We aim to reply within one business day.</p></div>
    <a class="btn" href="#enquiry-form">Book a free call</a>
  </div>"""


def render_live(c):
    """Production version: indexable, live nav links only, Netlify form, no sandbox flag."""
    from build_sandbox_calcs import FAQ_SCRIPT
    from build_sandbox_site import MENU_SCRIPT_NAV, THEME_CSS, NAV_CSS
    c = dict(c)
    slug = c["slug"]
    url = f"{SITE}/{slug}"
    secs = ""
    for s in c.get("sections", []):
        secs += f"    <h2>{s['h2']}</h2>\n"
        for para in s.get("paras", []):
            secs += f"    <p>{para}</p>\n"
        if s.get("bullets"):
            secs += '    <ul class="checklist">\n' + "".join(f"      <li>{b}</li>\n" for b in s["bullets"]) + "    </ul>\n"
        if s.get("callout"):
            secs += f'    <div class="callout"><p>{s["callout"]}</p></div>\n'
    faqs = ""
    for q in c.get("faqs", []):
        ans = q["a"] if isinstance(q["a"], list) else [q["a"]]
        inner = "".join(f"<p>{a}</p>" for a in ans)
        faqs += (f'      <div class="faq-item">\n        <button type="button" class="faq-question">{q["q"]}</button>\n'
                 f'        <div class="faq-answer">{inner}</div>\n      </div>\n')
    schema = build_schema(c)
    badge = c.get("badge", "Guides")
    page = f"""<!DOCTYPE html>
<html lang="en" data-theme="light-editorial">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="page-family" content="themed">
<meta name="robots" content="index, follow">
<title>{esc(c["title"])}</title>
<meta name="description" content="{esc(c["meta"])}">
<link rel="canonical" href="{url}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">
{schema}
</script>
<style>
{THEME_CSS}
{NAV_CSS}
</style>
</head>
<body>
{live_header(slug)}
<div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <span>{c.get("breadcrumb_name", "Guides")}</span></nav>
  <section class="hero-hub">
    <span class="badge">{badge}</span>
    <h1>{c["h1"]}</h1>
    <p class="sub">{c["sub"]}</p>
  </section>
  <article class="article">
{(''.join(f'    <p class="lead">{p}</p>\n' for p in c.get("lead_paras", [])))}    {secs}{('    <div class="faq-section">\n      <h2>Frequently Asked Questions</h2>\n' + faqs + '    </div>\n') if faqs else ''}  </article>
  {live_band()}
  {live_form(slug)}
</div>
{live_footer()}
{MENU_SCRIPT_NAV}
{FAQ_SCRIPT}
</body>
</html>
"""
    return page


def render(c, sandbox=True):
    slug = c["slug"]
    url = f"{SITE}/{slug}"
    secs = ""
    for s in c.get("sections", []):
        secs += f"    <h2>{s['h2']}</h2>\n"
        for p in s.get("paras", []):
            secs += f"    <p>{p}</p>\n"
        if s.get("bullets"):
            secs += '    <ul class="checklist">\n' + "".join(f"      <li>{b}</li>\n" for b in s["bullets"]) + "    </ul>\n"
        if s.get("callout"):
            secs += f'    <div class="callout"><p>{s["callout"]}</p></div>\n'
    faqs = ""
    for q in c.get("faqs", []):
        ans = q["a"] if isinstance(q["a"], list) else [q["a"]]
        inner = "".join(f"<p>{a}</p>" for a in ans)
        faqs += (f'      <div class="faq-item">\n        <button type="button" class="faq-question">{q["q"]}</button>\n'
                 f'        <div class="faq-answer">{inner}</div>\n      </div>\n')
    crumb_html = f'<a href="/">Home</a> / <span>{c.get("breadcrumb_name", "Guides")}</span>'
    badge = c.get("badge", "Guides")
    badge_html = f'    <span class="badge">{badge}</span>\n'
    meta_robots = '<meta name="robots" content="noindex,nofollow">' if sandbox else '<meta name="robots" content="index, follow">'
    schema = build_schema(c)
    page = f"""<!DOCTYPE html>
<html lang="en" data-theme="light-editorial">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="page-family" content="themed">{meta_robots}
<title>{esc(c["title"])}</title>
<meta name="description" content="{esc(c["meta"])}">
<link rel="canonical" href="{url}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">
{schema}
</script>
<style>
{THEME_CSS}
{NAV_CSS}
</style>
</head>
<body>
{header_html(slug if slug in ("blog", "suburbs", "about-us") else "")}
<div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb">{crumb_html}</nav>
  <section class="hero-hub">
{badge_html}    <h1>{c["h1"]}</h1>
    <p class="sub">{c["sub"]}</p>
  </section>
  <article class="article">
{(''.join(f'    <p class="lead">{p}</p>\n' for p in c.get("lead_paras", [])))}    {secs}{('    <div class="faq-section">\n      <h2>Frequently Asked Questions</h2>\n' + faqs + '    </div>\n') if faqs else ''}  </article>
  {band_html()}
  {form_html(slug)}
</div>
{footer_html()}
{MENU_SCRIPT_NAV}
{FAQ_SCRIPT}
</body>
</html>
"""
    return page
