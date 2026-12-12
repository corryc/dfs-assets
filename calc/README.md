# DFS calculators

One source, seven pages. Edit here, rebuild, never edit the built HTML.

- `engine.js` pure maths (no DOM). `ui.js` widget. `calc.css` widget styles (locked palette, radii 6px and 12px, breakpoints 960 and 600).
- Pages come from `content/<slug>.json` with a `calculator: {id, preset}` key. `scripts/build_pages.py` inlines engine, UI and CSS into each page.
- Calculator ids: repayment, extra, offset, refinance, io, deposit. The rate rise stress test is inside `repayment`.

## Tests (run before every push)

```
node --test calc/tests/engine.test.js                       # maths: known values, hand checks, fuzz invariants
python3 calc/tests/crosscheck.py <(node calc/tests/crosscheck_dump.js)   # independent Decimal re-implementation, 300 cases
JSDOM_PATH=/path/to/node_modules/jsdom node --test calc/tests/           # built pages: inputs, errors, CTA to form, UI fuzz
```

Then `python3 scripts/pre_push_check.py <slug>` and the dfs-ad-compliance read-through.
