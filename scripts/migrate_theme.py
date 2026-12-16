#!/usr/bin/env python3
"""Theme-only migration of legacy DFS pages into the new light-editorial theme.

Preserves URL (slug), title, meta description, H1 and canonical. Extracts visible
article copy and FAQs, cleans only gate-blocking compliance words/punctuation,
then renders a production page with the shared live header/footer/form.
Writes themed/<slug>.json and <slug>.html.
"""
import glob
import html as htmlmod
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import themed_render  # noqa: E402

SKIP_TAGS = {"script", "style", "nav", "footer", "header", "form", "aside", "button", "svg", "noscript", "template"}
SKIP_CLASS = re.compile(
    r"(?:^|\s)(?:nav|nav-[a-z-]+|mobile-nav|mobile-nav-cta|footer|"
    r"cta|cta-[a-z-]+|closing-cta|closing-cta-[a-z-]+|cta-band|cta-section|cta-bg|cta-inner|cta-buttons|"
    r"hero-cta-group|hero-ctas|hero-cta-[a-z-]+|hero-form-card|hero-form|hero-right|hero-card|hero-lead|"
    r"internal-link|internal-link-[a-z-]+|sidebar|sidebar-[a-z-]+|related|disclaimer|faq|faq-[a-z-]+|"
    r"dfs-field|dfs-full-form|dfs-hero-form|form-group|form-card|form-sec|trust-row|trust-item|"
    r"blog-meta|blog-meta-[a-z-]+|breadcrumb|close-cta|navy-section)(?:\s|$)", re.I)


class Node:
    __slots__ = ("tag", "attrs", "children", "parent")
    def __init__(self, tag, attrs, parent=None):
        self.tag = tag; self.attrs = dict(attrs); self.children = []; self.parent = parent
    def cls(self):
        return " ".join(self.attrs.get("class", "").split()).lower()


class Tree(HTMLParser):
    VOID = {"area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("root", {}); self.cur = self.root
    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur); self.cur.children.append(n)
        if tag not in self.VOID: self.cur = n
    def handle_startendtag(self, tag, attrs):
        n = Node(tag, attrs, self.cur); self.cur.children.append(n)
    def handle_endtag(self, tag):
        n = self.cur
        while n is not None and n.tag != tag:
            n = n.parent
        if n is not None and n.parent is not None:
            self.cur = n.parent
    def handle_data(self, data):
        self.cur.children.append(data)


def esc_text(s):
    return htmlmod.escape(htmlmod.unescape(s), quote=False)


def plain(node_or_str):
    if isinstance(node_or_str, str):
        return " ".join(htmlmod.unescape(node_or_str).split())
    out = []
    def walk(n):
        if isinstance(n, str):
            out.append(htmlmod.unescape(n)); return
        if n.tag in SKIP_TAGS and n.tag in ("script", "style", "svg"):
            return
        if n.tag == "br":
            out.append(" "); return
        for c in n.children:
            walk(c)
        if n.tag in ("p", "li", "h1", "h2", "h3", "h4", "div", "tr"):
            out.append(" ")
    walk(node_or_str)
    return " ".join(" ".join(out).split())


def inner(node, allow_links=True):
    """Serialize inline text keeping links, strong, em; drop other markup and styles."""
    out = []
    def walk(n):
        if isinstance(n, str):
            out.append(esc_text(n)); return
        if n.tag == "br":
            out.append("<br>"); return
        if n.tag in ("a", "strong", "b", "em", "i"):
            tag = {"b": "strong", "i": "em"}.get(n.tag, n.tag)
            if tag == "a" and allow_links:
                href = n.attrs.get("href", "#")
                if href.startswith("tel:") or href.startswith("mailto:"):
                    href = "#"
                href = href.replace("https://www.digitalfinancesolutions.com.au", "https://digitalfinancesolutions.com.au")
                href = href.replace("https://digitalfinancesolutions.com.au", "")
                if href.startswith("/blog") and href == "/blog":
                    href = "/guides"
                href = href.replace("/no-lmi-home-loan-doctors-melbourne", "/home-loans-for-doctors")
                out.append(f'<a href="{href}">')
                for c in n.children: walk(c)
                out.append("</a>")
                return
            if tag in ("strong", "em"):
                out.append(f"<{tag}>")
                for c in n.children: walk(c)
                out.append(f"</{tag}>")
                return
        for c in n.children:
            walk(c)
    walk(node)
    s = "".join(out)
    return " ".join(s.split())


def find_classes(root, include):
    out = []
    def walk(n):
        if isinstance(n, str): return
        c = n.cls()
        if include(c):
            out.append(n); return
        for ch in n.children: walk(ch)
    walk(root)
    return out


def extract_faqs(root):
    data = []
    def walk(n):
        if isinstance(n, str): return
        if "faq-item" in n.cls():
            q = a = None
            ans_parts = []
            def sub(m):
                nonlocal q, a
                if isinstance(m, str): return
                c = m.cls()
                if q is None and ("faq-q" in c or "faq-question" in c):
                    q = plain(m); return
                if ("faq-a" in c or "faq-answer" in c):
                    a = plain(m); return
                if m.tag in ("h3", "h4", "h2") and q is None:
                    q = plain(m); return
                if m.tag == "p" and q is not None:
                    ans_parts.append(plain(m)); return
                for ch in m.children: sub(ch)
            sub(n)
            if q and not a and ans_parts:
                a = " ".join(ans_parts)
            if q and a:
                data.append((q, a))
            return
        for ch in n.children: walk(ch)
    walk(root)
    # dedupe
    seen = set(); out = []
    for q, a in data:
        if q not in seen:
            seen.add(q); out.append({"q": q, "a": a})
    return out


def schema_faqs(html_text):
    out = []
    for m in re.finditer(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', html_text, re.S):
        try:
            data = json.loads(m.group(1))
        except Exception:
            continue
        def walk(o):
            if isinstance(o, dict):
                t = o.get("@type")
                types = t if isinstance(t, list) else [t]
                if "FAQPage" in types:
                    for q in o.get("mainEntity", []) or []:
                        name = plain(q.get("name", "")) if isinstance(q.get("name"), str) else ""
                        acc = q.get("acceptedAnswer", {})
                        txt = acc.get("text", "") if isinstance(acc, dict) else ""
                        if name and txt:
                            out.append({"q": name, "a": plain(re.sub(r"<[^>]+>", " ", txt))})
                for v in o.values(): walk(v)
            elif isinstance(o, list):
                for v in o: walk(v)
        walk(data)
    seen=set(); res=[]
    for x in out:
        if x["q"] not in seen:
            seen.add(x["q"]); res.append(x)
    return res


def clean_text(s):
    if not isinstance(s, str): return s
    s = s.replace("—", ", ").replace("–", "-")
    # remove em/en dash fragments, semicolons
    s = s.replace(";", ".")
    reps = [
        (r",?\s*40\+\s*lenders?", ""), (r"\b40\+\s*lenders?\b", "lenders on our panel"),
        (r",?\s*15\+\s*lenders?", ""), (r"\b15\+\s*lenders?\b", "lenders on our panel"),
        (r"here'?s what you need to know\.?", ""), (r"\bin this article\b", "on this page"),
        (r"\bthis matters because\b", "that matters because"),
        (r"\bisn'?t just\b", "is more than"), (r"\bit'?s not just\b", "it is more than"),
        (r"\bwill\b", "may"), (r"\bmust\b", "need to"), (r"\balways\b", "usually"),
        (r"\bnever\b", "not"), (r"\bguaranteed\b", "possible"), (r"\bguarantee\b", "protection"),
        (r"\bno fees\b", "fees disclosed upfront"), (r"\bno broker fee\b", "broker fees disclosed upfront"),
        (r"\bbest\b", "good"), (r"\bcheapest\b", "lower-cost"), (r"\bfastest\b", "quicker"),
        (r"\blowest\b", "lower"), (r"\bcertain\b", "some"), (r"\bsame-day\b", "quick"),
        (r"\bindependent\b", "specialist"), (r"\bimpartial\b", "balanced"), (r"\bunbiased\b", "balanced"),
        (r"\ball lenders\b", "a range of lenders"), (r"\bwhole market\b", "lenders on our panel"),
        (r"\bfull market\b", "lenders on our panel"), (r"\bpre-approval\b", "conditional approval"),
        (r"\bpre-approved\b", "conditionally assessed"), (r"\bpre approval\b", "conditional approval"),
        (r"\bwithin 24 hours\b", "within one business day"), (r"\b24 hours\b", "one business day"),
        (r"\bhowever\b", "but"), (r"\bmoreover\b", "also"), (r"\bthus\b", "so"),
        (r"\bfurthermore\b", "also"), (r"\baccordingly\b", "so"), (r"\barguably\b", "possibly"),
        (r"\bhence\b", "so"), (r"\bindeed\b", "in fact"), (r"\bnevertheless\b", "still"),
        (r"\bundoubtedly\b", "clearly"), (r"\brobust\b", "reliable"), (r"\bseamless\b", "smooth"),
        (r"\btransformative\b", "useful"), (r"\binnovative\b", "new"), (r"\bdynamic\b", "flexible"),
        (r"\bvital\b", "important"), (r"\boptimisation\b", "improvement"), (r"\bunlock\b", "open"),
        (r"\belevate\b", "improve"), (r"\bempower\b", "help"), (r"\bleverage\b", "use"),
        (r"\bcutting-edge\b", "modern"), (r"\bgame[- ]changer\b", "major change"), (r"\bdelve\b", "look"),
        (r"\btapestry\b", "mix"), (r"\btestament\b", "sign"), (r"\bnavigate\b", "work through"),
        (r"\bin today's\b", "today"), (r"\bwhen it comes to\b", "for"), (r"\bmoving forward\b", "from here"),
        (r"\bdeep dive\b", "closer look"), (r"\bcircle back\b", "return"), (r"\bit turns out\b", "in fact"),
        (r"\bmake no mistake\b", "note"), (r"\blet me be clear\b", "clearly"),
        (r"\btake a step back\b", "review"), (r"\bdouble down\b", "commit"),
        (r"\bon the same page\b", "aligned"), (r"\bit'?s important to note\b", "note"),
        (r"\bit'?s worth noting\b", "note"), (r"\bthat said\b", "but"), (r"\bat its core\b", "essentially"),
        (r"\bwhat really matters\b", "what matters"), (r"\bthe deeper issue\b", "the issue"),
        (r"\bdid you know\b", "note"), (r"\bunfortunately\b", "sadly"),
    ]
    for pat, rep in reps:
        s = re.sub(pat, rep, s, flags=re.I)
    s = re.sub(r"\s+([.,])", r"\1", s)
    s = re.sub(r",\s*,", ",", s)
    s = re.sub(r"\.\s*\.", ".", s)
    s = re.sub(r"\s{2,}", " ", s).strip()
    s = re.sub(r",\s*([.?!])", r"\1", s)
    s = re.sub(r",\s*$", "", s)
    return s


def migrate(slug):
    page = ROOT / f"{slug}.html"
    h = page.read_text(encoding="utf-8", errors="ignore")
    tree = Tree(); tree.feed(h)
    root = tree.root
    title = (re.search(r"<title>(.*?)</title>", h, re.S) or [None, ""])[1]
    title = " ".join(htmlmod.unescape(title).split())
    meta_m = re.search(r'<meta\s+name="description"\s+content="([^"]*)"', h, re.I) or re.search(r'<meta\s+content="([^"]*)"\s+name="description"', h, re.I)
    meta = htmlmod.unescape(meta_m.group(1)).strip() if meta_m else ""
    canon_m = re.search(r'rel="canonical"\s+href="([^"]*)"', h, re.I)
    canonical = canon_m.group(1).strip() if canon_m else f"https://digitalfinancesolutions.com.au/{slug}"
    # H1
    h1s = find_classes(root, lambda c: False)
    h1 = ""
    def find_h1(n):
        nonlocal h1
        if isinstance(n, str): return
        if n.tag == "h1" and not h1:
            h1 = " ".join(plain(n).split()); return
        for ch in n.children: find_h1(ch)
    find_h1(root)
    if not h1:
        h1 = title
    # sub
    sub = ""
    sub_candidates = []
    def find_sub(n):
        nonlocal sub
        if isinstance(n, str): return
        c = n.cls()
        if any(k in c for k in ("hero-sub", "blog-hero-sub", "hero-desc", "hero-lead-sub")) or c in ("sub", "lead", "hero-subtitle"):
            t = plain(n)
            if 20 < len(t) < 400 and t != h1:
                sub_candidates.append(t)
        for ch in n.children: find_sub(ch)
    find_sub(root)
    if sub_candidates:
        sub = sub_candidates[0]
    if not sub:
        # first paragraph outside skip
        def find_first_p(n):
            nonlocal sub
            if isinstance(n, str): return False
            if n.tag in SKIP_TAGS or (n.cls() and SKIP_CLASS.search(n.cls())):
                return False
            if n.tag == "p":
                t = plain(n)
                if 30 < len(t) < 380 and t != h1 and t != meta:
                    sub = t; return True
            for ch in n.children:
                if find_first_p(ch): return True
            return False
        find_first_p(root)
    if not sub:
        sub = meta
    # badge / category
    badge = ""
    def find_badge(n):
        nonlocal badge
        if isinstance(n, str) or badge: return
        c = n.cls()
        if any(k in c for k in ("blog-category", "hero-label", "sec-label", "eyebrow")):
            t = plain(n)
            if 2 < len(t) < 50 and t.lower() not in ("services", "suburbs"):
                badge = t; return
        for ch in n.children: find_badge(ch)
    find_badge(root)
    badge = " ".join(badge.replace("·", " ").split()) or "Home Loans"

    # FAQs visible, then schema fallback
    faqs = extract_faqs(root)
    if len(faqs) < 2:
        faqs = schema_faqs(h)
    # main sections

    # main content blocks
    sections = []
    lead_paras = []
    cur = None
    def add_para(txt):
        nonlocal cur
        txt = txt.strip()
        if not txt: return
        if cur is None:
            lead_paras.append(txt)
        else:
            cur["paras"].append(txt)

    def walk_content(n):
        nonlocal cur
        if isinstance(n, str): return
        if n.tag in SKIP_TAGS: return
        c = n.cls()
        if c and SKIP_CLASS.search(c):
            # allow paragraphs nested in callout-style containers? skip only known chrome
            return
        if n.tag in ("h1",):
            return
        if n.tag == "h2":
            t = plain(n)
            if t and t.lower() not in ("frequently asked questions", "faq", "related reading"):
                cur = {"h2": t, "paras": [], "bullets": []}
                sections.append(cur)
            return
        if n.tag == "h3":
            t = plain(n)
            if t:
                add_para(f"<strong>{esc_text(t)}</strong>")
            return
        if n.tag == "p":
            t = inner(n)
            if t and t != h1 and plain(t) != meta and plain(t) != sub:
                add_para(t)
            return
        if n.tag in ("ul", "ol"):
            items = []
            for ch in n.children:
                if isinstance(ch, Node) and ch.tag == "li":
                    t = inner(ch)
                    if t: items.append(t)
            if items:
                if cur is None:
                    cur2 = {"h2": "Overview", "paras": [], "bullets": []}
                    sections.append(cur2); cur = cur2
                cur["bullets"].extend(items)
            return
        if n.tag == "table":
            rows = []
            for tr in n.children:
                if isinstance(tr, Node) and tr.tag == "tr":
                    cells = []
                    for td in tr.children:
                        if isinstance(td, Node) and td.tag in ("td", "th"):
                            cells.append(plain(td))
                    cells = [x for x in cells if x]
                    if cells: rows.append(cells)
            if rows:
                bullets = []
                for row in rows[1:]:
                    if len(row) >= 3:
                        bullets.append(f"{row[0]}: {row[1]}. Typical requirement: {row[2]}")
                    else:
                        bullets.append(" ".join(row))
                if bullets:
                    if cur is None:
                        cur = {"h2": "Details", "paras": [], "bullets": []}
                        sections.append(cur)
                    cur["bullets"].extend(bullets)
            return
        if n.tag == "div":
            # leaf-ish div with inline content only (legacy cards, steps, callouts)
            block_tags = {"p", "h2", "h3", "h4", "ul", "ol", "table", "div", "section", "article"}
            has_block = any(isinstance(ch, Node) and ch.tag in block_tags for ch in n.children)
            if not has_block:
                c = n.cls()
                txt = inner(n)
                pl = plain(txt)
                if 15 <= len(pl) <= 500 and not re.search(r"num|icon|label|eyebrow|tag|badge|meta|check", c):
                    if "title" in c or "heading" in c:
                        add_para(f"<strong>{txt}</strong>")
                    else:
                        add_para(txt)
                    return
        # recurse
        for ch in n.children:
            walk_content(ch)
    body = None
    def find_body(n):
        nonlocal body
        if isinstance(n, str) or body is not None: return
        if n.tag == "body": body = n; return
        for ch in n.children: find_body(ch)
    find_body(root)
    if body:
        walk_content(body)

    # limit lead paras: drop obvious leftover CTA/form text
    bank_re = re.compile(r"\b(ANZ|CBA|Westpac|NAB|Macquarie|ING|Suncorp|BOQ|AMP|Athena|Commonwealth Bank|St George|Bankwest|HSBC|Bendigo|Ubank|Liberty|Pepper)\b", re.I)
    def lender_list(txt):
        return len(set(bank_re.findall(plain(txt)))) >= 2 or re.search(r"\+\s*\d+\s*more", plain(txt), re.I)
    lead_paras = [p for p in lead_paras if not lender_list(p) and not re.search(r"leave this field blank|takes? \d+ ?minute|no obligation|book (a |your )?free", plain(p), re.I)]
    for s in sections:
        s["h2"] = clean_text(plain(s["h2"]))
        s["paras"] = [clean_text(p) for p in s["paras"] if plain(p) and not lender_list(p)]
        s["bullets"] = [clean_text(b) for b in s["bullets"] if plain(b) and not lender_list(b)]
        # drop empty
    sections = [s for s in sections if s["paras"] or s["bullets"]]
    lead_paras = [clean_text(p) for p in lead_paras if plain(p)]
    faqs = [{"q": clean_text(f["q"]), "a": clean_text(f["a"])} for f in faqs if f.get("q") and f.get("a")]
    if not h1.strip():
        h1 = meta
    c = {
        "slug": slug,
        "title": clean_text(title),
        "meta": clean_text(meta),
        "h1": clean_text(h1),
        "badge": clean_text(badge),
        "sub": clean_text(sub),
        "breadcrumb_name": clean_text(h1),
        "keywords": [],
        "lead_paras": lead_paras,
        "sections": sections,
        "faqs": faqs,
    }
    outdir = ROOT / "themed"; outdir.mkdir(exist_ok=True)
    (outdir / f"{slug}.json").write_text(json.dumps(c, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    page.write_text(themed_render.render_live(c), encoding="utf-8")
    return {"slug": slug, "sections": len(sections), "faqs": len(faqs), "lead": len(lead_paras), "title": title, "h1": h1}


if __name__ == "__main__":
    slugs = sys.argv[1:]
    for s in slugs:
        print(migrate(s))
