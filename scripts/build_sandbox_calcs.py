#!/usr/bin/env python3
"""Copy the built calculator pages into sandbox/calc/ for the dfs.corry.cloud Calculators tab.
Adds noindex, a sandbox banner, disables the enquiry form and keeps links inside the sandbox.
Sandbox is gitignored and behind Access. Never push it. Rebuild pages first with scripts/build_pages.py."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "sandbox" / "calc"
OUT.mkdir(parents=True, exist_ok=True)
SLUGS = ["mortgage-repayment-calculator", "mortgage-repayments-on-1-million", "offset-account-calculator",
         "extra-repayments-calculator", "refinance-calculator", "interest-only-calculator", "deposit-calculator"]
BANNER = ('<div style="background:#f59e0b;color:#0d1b2e;text-align:center;font:700 13px Manrope,sans-serif;padding:6px 12px">'
          'SANDBOX PREVIEW. Not live. Not indexed. The enquiry form is switched off here.</div>')
SCRIPT = """<script>
document.addEventListener('submit',function(e){e.preventDefault();var n=document.querySelector('.dfs-form-note');
alert('Sandbox preview: the enquiry form is switched off. On the live site this sends to DFS.');},true);
(function(){var live=%s;document.querySelectorAll('a[href^="/"]').forEach(function(a){
var p=a.getAttribute('href').replace(/^\\//,'').split(/[#?]/)[0];
if(live.indexOf(p)>-1){a.setAttribute('href',p+'.html');}else{a.setAttribute('href','#');a.title='Page not in the sandbox';}});})();
</script>"""
for s in SLUGS:
    h = (ROOT / f"{s}.html").read_text(encoding="utf-8")
    h = h.replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n  <meta name="robots" content="noindex,nofollow">', 1)
    h = re.sub(r"<body[^>]*>", lambda m: m.group(0) + "\n" + BANNER, h, count=1)
    h = h.replace("</body>", SCRIPT % str(SLUGS).replace("'", '"') + "\n</body>")
    (OUT / f"{s}.html").write_text(h, encoding="utf-8")
    print("sandbox/calc/" + s + ".html", len(h))
