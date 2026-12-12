"""Independent check of the JS engine. No closed-form PMT: the payment is found by bisection
on a Decimal month-by-month simulation, so a formula error in engine.js cannot hide."""
import json, sys
from decimal import Decimal as D, getcontext
getcontext().prec = 40
PPY = {"monthly": 12, "fortnightly": 26, "weekly": 52}

def run(p, r, pay, n, lump=D(0), extra=D(0), offset=D(0)):
    bal = p - lump; interest = D(0); k = 0
    while bal > D("0.005") and k < 100 * 52:
        eff = max(D(0), bal - min(offset, bal)); i = eff * r; interest += i
        pm = pay + extra
        if pm >= bal + i: bal = D(0)
        else: bal = bal + i - pm
        k += 1
    return k, interest, bal

def solve(p, r, n):
    lo, hi = D(0), p * 2
    for _ in range(200):
        mid = (lo + hi) / 2
        bal = p
        for _ in range(n): bal = bal + bal * r - mid
        if bal > 0: lo = mid
        else: hi = mid
    return (lo + hi) / 2

cases = json.load(open(sys.argv[1])); bad = 0
for c in cases:
    ppy = PPY[c["freq"]]; r = D(str(c["rate"])) / 100 / ppy; p = D(c["amount"]); n = c["years"] * ppy
    pay = solve(p, r, n)
    tot_int = pay * n - p
    if abs(float(pay) - c["payment"]) > 1e-6 or abs(float(tot_int) - c["totalInterest"]) > 0.01:
        bad += 1; print("REPAY MISMATCH", c["amount"], c["rate"], c["years"], c["freq"], float(pay), c["payment"])
    rm = D(str(c["rate"])) / 100 / 12; nm = c["years"] * 12; pm = solve(p, rm, nm)
    k, i, _ = run(p, rm, pm, nm, lump=D(c["lump"]), extra=D(c["extra"]))
    if k != c["xPeriods"] or abs(float(i) - c["xInterest"]) > 0.05:
        bad += 1; print("EXTRA MISMATCH", c, k, float(i))
    k, i, _ = run(p, rm, pm, nm, offset=D(c["offset"]))
    if k != c["oPeriods"] or abs(float(i) - c["oInterest"]) > 0.05:
        bad += 1; print("OFFSET MISMATCH", c, k, float(i))
print(f"{len(cases)} cases, {bad} mismatches")
sys.exit(1 if bad else 0)
