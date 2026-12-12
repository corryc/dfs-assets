#!/usr/bin/env python3
"""DFS page generator (stdlib only, no build step on Netlify).

Reads content/<slug>.json, stamps head, hero, article, sidebar, form, closing CTA,
schema and compliance blocks from dfs-blog-template-LOCKED.html and
dfs-blog-base.css, writes <slug>.html to the repo root, then runs validate-blog.js.

Usage:
  python3 scripts/build_pages.py                 # build every content/*.json
  python3 scripts/build_pages.py <slug> [<slug>] # build selected pages
  python3 scripts/build_pages.py --out DIR ...   # write somewhere other than root

Never pushes. Output still needs the dfs-ad-compliance read-through and Corry's approval.
The word lint below is a fast pre-check, not a compliance review.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://digitalfinancesolutions.com.au"
TEMPLATE = (ROOT / "dfs-blog-template-LOCKED.html").read_text(encoding="utf-8")
BASE_CSS = (ROOT / "dfs-blog-base.css").read_text(encoding="utf-8")

RISK_WORDS = [
    "guarantee", "guaranteed", "will", "must", "always", "never", "no fees",
    "best rate", "best rates", "fastest", "certain", "lowest rate", "cheapest",
    "approved today", "same-day", "same day", "40+",
]
BANNED_STYLE = [
    "accordingly", "arguably", "hence", "however", "indeed", "moreover",
    "nevertheless", "thus", "undoubtedly", "robust", "seamless", "transformative",
    "innovative", "dynamic", "vital", "optimisation",
]


def esc_attr(s):
    return s.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;")


def section_between(start, end):
    a = TEMPLATE.index(start)
    b = TEMPLATE.index(end, a)
    return TEMPLATE[a:b]


def build_schema(c, url):
    faq = [
        {"@type": "Question", "name": q["q"],
         "acceptedAnswer": {"@type": "Answer", "text": re.sub(r"<[^>]+>", "", " ".join(q["a"]))}}
        for q in c["faqs"]
    ]
    crumbs = [{"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"}]
    for i, (name, path) in enumerate(c.get("breadcrumb_mid", []), start=2):
        crumbs.append({"@type": "ListItem", "position": i, "name": name, "item": SITE + path})
    crumbs.append({"@type": "ListItem", "position": len(crumbs) + 1, "name": c["breadcrumb_name"], "item": url})
    org = {"@type": "Organization", "name": "Digital Finance Solutions", "url": SITE}
    graph = [
        {"@type": "Article", "headline": c["headline"], "description": c["meta"],
         "datePublished": c["published_iso"], "dateModified": c["published_iso"],
         "author": org,
         "publisher": dict(org, logo={"@type": "ImageObject", "url": SITE + "/dfs-logo.png"}),
         "mainEntityOfPage": {"@type": "WebPage", "@id": url},
         "articleSection": c.get("article_section", "Home Loans"),
         "keywords": c["keywords"]},
        {"@type": "FAQPage", "mainEntity": faq},
        {"@type": "BreadcrumbList", "itemListElement": crumbs},
    ]
    return json.dumps({"@context": "https://schema.org", "@graph": graph}, indent=2, ensure_ascii=False)


ICON_CLOCK = '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>'
ICON_DOC = '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline>'
ICON_PIN = '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle>'


def meta_item(icon, text):
    return (f'      <div class="blog-meta-item">\n        <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">{icon}</svg>\n'
            f'        <span>{text}</span>\n      </div>\n')


def build_widget(c):
    """Optional calculator widget. content key: calculator = {id, preset}. Returns (html, css, js)."""
    cal = c.get("calculator")
    if not cal:
        return "", "", ""
    preset = json.dumps(cal.get("preset", {}), separators=(",", ":"))
    html = f'\n    <div class="dfs-calc" data-calc="{cal["id"]}" data-preset=\'{preset}\'></div>\n'
    css = (ROOT / "calc" / "calc.css").read_text(encoding="utf-8")
    js = (ROOT / "calc" / "engine.js").read_text(encoding="utf-8") + "\n" + (ROOT / "calc" / "ui.js").read_text(encoding="utf-8")
    return html, css, js


def build_article(c):
    out = [f'    <div class="intro-box">\n      <p>{c["intro"]}</p>\n    </div>\n']
    out.append(build_widget(c)[0])
    for s in c["sections"]:
        out.append(f'\n    <h2>{s["h2"]}</h2>\n')
        for p in s.get("paras", []):
            out.append(f"    <p>{p}</p>\n")
        if s.get("checklist"):
            out.append('    <ul class="checklist">\n' + "".join(f"      <li>{i}</li>\n" for i in s["checklist"]) + "    </ul>\n")
        if s.get("callout"):
            out.append(f'    <div class="callout">\n      <p><strong>{s["callout"][0]}</strong> {s["callout"][1]}</p>\n    </div>\n')
        if s.get("tip"):
            out.append(f'    <div class="tip-card">\n      <p>{s["tip"]}</p>\n    </div>\n')
    ln = c["link"]
    out.append(f'\n    <div class="internal-link-block">\n      <h3>{ln["heading"]}</h3>\n      <p>{ln["text"]}</p>\n'
               f'      <a href="{ln["href"]}">{ln["label"]}</a>\n    </div>\n')
    faq = ['\n    <div class="faq-section">\n      <h2>Frequently Asked Questions</h2>\n']
    for q in c["faqs"]:
        ans = "".join(f"          <p>{a}</p>\n" for a in q["a"])
        faq.append(f'\n      <div class="faq-item">\n        <button class="faq-question">\n          <span>{q["q"]}</span>\n'
                   f'          <span class="faq-toggle">+</span>\n        </button>\n        <div class="faq-answer">\n{ans}        </div>\n      </div>\n')
    faq.append("    </div>\n")
    out.append("".join(faq))
    return "".join(out)


def build_sidebar(c):
    sb = c["sidebar"]
    facts = "".join(f"        <li>{f}</li>\n" for f in sb["facts"])
    return ('  <aside class="sidebar">\n    <div class="sidebar-cta">\n      <h3>Ready to get started?</h3>\n'
            f'      <p>{sb["cta"]}</p>\n'
            "      <button onclick=\"document.querySelector('.form-section').scrollIntoView({behavior: 'smooth'})\">Book Free Call</button>\n"
            f'    </div>\n\n    <div class="sidebar-facts">\n      <h4>Quick Facts</h4>\n      <ul>\n{facts}      </ul>\n    </div>\n  </aside>\n')


def build(slug, out_dir):
    c = json.loads((ROOT / "content" / f"{slug}.json").read_text(encoding="utf-8"))
    url = f"{SITE}/{slug}"
    form_and_cta = section_between("<!-- ===== CONTACT FORM SECTION", "<!-- FOOTER INJECTED")
    form_and_cta = form_and_cta.replace("[slug]-enquiry", f"{slug}-enquiry")
    form_and_cta = form_and_cta.replace('data-netlify="true" netlify-honeypot="bot-field">',
                                        'data-netlify="true" netlify-honeypot="bot-field" action="/thank-you">')
    form_and_cta = re.sub(r"<h2>\[Topic-specific headline[^<]*</h2>", f'<h2>{c["closing_h2"]}</h2>', form_and_cta)
    form_and_cta = form_and_cta.replace("[topic]", c["wa_topic"].replace(" ", "%20"))
    tail = TEMPLATE[TEMPLATE.index("<!-- FOOTER INJECTED"):]

    _, wcss, wjs = build_widget(c)
    widget_style = f"  <style>\n{wcss}\n  </style>\n" if wcss else ""
    if wjs:
        tail = tail.replace("<!-- FAQ ACCORDION FUNCTIONALITY -->", f"<!-- CALCULATOR (engine + ui, generated from calc/) -->\n<script>\n{wjs}\n</script>\n\n<!-- FAQ ACCORDION FUNCTIONALITY -->")

    head = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="page-type" content="{c.get("page_type", "landing-page")}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{esc_attr(c["title"])}</title>
  <meta name="description" content="{esc_attr(c["meta"])}">
  <meta property="og:title" content="{esc_attr(c["title"])}">
  <meta property="og:description" content="{esc_attr(c["meta"])}">
  <meta property="og:url" content="{url}">

  <script type="application/ld+json">
  {build_schema(c, url)}
  </script>

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet">

  <style>
{BASE_CSS}
  </style>
{widget_style}
  <script src="https://corryc.github.io/dfs-assets/dfs-nav-loader.js"></script>
  <link rel="canonical" href="{url}">
</head>
<body>

<!-- NAV INJECTED BY LOADER -->

<section class="blog-hero">
  <div class="blog-hero-inner">
    <div class="blog-category"><span class="blog-category-dot"></span>{c["category"]}</div>
    <h1>{c["h1"]}</h1>
    <p class="blog-hero-sub">{c["sub"]}</p>

    <div class="blog-meta">
{meta_item(ICON_CLOCK, c["read_time"])}{meta_item(ICON_DOC, c["published_label"])}{meta_item(ICON_PIN, c["location"])}    </div>
  </div>
</section>

<section class="blog-body">
  <article class="blog-article">
{build_article(c)}  </article>

{build_sidebar(c)}</section>

"""
    html = head + form_and_cta + tail
    out = Path(out_dir) / f"{slug}.html"
    out.write_text(html, encoding="utf-8")
    return out, c


def lint(html_text, slug):
    html_text = html_text[html_text.index("<body"):]
    body = re.sub(r"<(script|style)[\s\S]*?</\1>", " ", html_text)
    body = re.sub(r"<[^>]+>", " ", body).lower()
    hits = []
    for w in RISK_WORDS + BANNED_STYLE:
        for m in re.finditer(r"(?<![a-z])" + re.escape(w) + r"(?![a-z])", body):
            ctx = body[max(0, m.start() - 40): m.end() + 40].replace("\n", " ")
            hits.append((w, " ".join(ctx.split())))
    if "—" in html_text or "–" in html_text or ";" in re.sub(r"<(script|style)[\s\S]*?</\1>", "", html_text).replace("&amp;", "&").replace("&nbsp;", " ").replace("&quot;", ""):
        hits.append(("punctuation", "em/en dash or semicolon in page text"))
    return hits


def main():
    args = sys.argv[1:]
    out_dir = ROOT
    if "--out" in args:
        i = args.index("--out")
        out_dir = Path(args[i + 1])
        out_dir.mkdir(parents=True, exist_ok=True)
        del args[i:i + 2]
    slugs = args or sorted(p.stem for p in (ROOT / "content").glob("*.json"))
    failed = 0
    for slug in slugs:
        out, c = build(slug, out_dir)
        print(f"built {out}")
        title_len, meta_len = len(c["title"]), len(c["meta"])
        print(f"  title {title_len} chars (target 50-60), meta {meta_len} chars (target 150-160)")
        for w, ctx in lint(out.read_text(encoding="utf-8"), slug):
            print(f"  LINT [{w}] ...{ctx}...")
        validator = ROOT / "validate-blog.js"
        if out_dir == ROOT:
            r = subprocess.run(["node", str(validator), str(out)], capture_output=True, text=True)
        else:
            # validator reads dfs-blog-base.css from its own folder, so copy-free: run from ROOT on the output path
            r = subprocess.run(["node", str(validator), str(out)], capture_output=True, text=True)
        print("  " + r.stdout.strip().replace("\n", "\n  "))
        failed += r.returncode != 0
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
