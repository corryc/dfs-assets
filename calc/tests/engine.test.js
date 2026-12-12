'use strict';
// Run: node --test calc/tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../engine.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} got ${a} (tol ${tol})`);

// Small seeded RNG so fuzz failures reproduce.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const R = rng(20261212);
const between = (a, b) => a + (b - a) * R();

/* ---------- published reference values ---------- */

test('repayment: known amortisation values (monthly)', () => {
  near(C.repayment({ amount: 1000000, rate: 6, years: 30, freq: 'monthly', type: 'pi' }).payment, 5995.5051, 0.001, '$1m 6% 30y');
  near(C.repayment({ amount: 500000, rate: 5, years: 25, freq: 'monthly', type: 'pi' }).payment, 2922.9500, 0.01, '$500k 5% 25y');
  near(C.repayment({ amount: 600000, rate: 6, years: 30, freq: 'monthly', type: 'pi' }).payment, 3597.3031, 0.001, '$600k 6% 30y');
  near(C.repayment({ amount: 360000, rate: 0, years: 30, freq: 'monthly', type: 'pi' }).payment, 1000, 1e-9, '0% rate');
});

test('repayment: interest only is balance x rate / periods', () => {
  const r = C.repayment({ amount: 1000000, rate: 6, years: 30, freq: 'monthly', type: 'io' });
  near(r.payment, 5000, 1e-9);
  near(r.totalInterest, 5000 * 360, 1e-6);
  assert.equal(r.balanceAtEnd, 1000000);
});

test('repayment: frequencies, totals and invariants', () => {
  for (const f of ['monthly', 'fortnightly', 'weekly']) {
    const r = C.repayment({ amount: 1000000, rate: 6, years: 30, freq: f, type: 'pi' });
    assert.ok(r.ok);
    near(r.totalPaid - 1000000, r.totalInterest, 1e-6, f + ' interest = paid - principal');
    assert.equal(r.periods, 30 * C.FREQ[f]);
  }
  // Weekly and fortnightly repayments should land within 1% of monthly x 12 / periods.
  const m = C.repayment({ amount: 1000000, rate: 6, years: 30, freq: 'monthly', type: 'pi' }).payment;
  const w = C.repayment({ amount: 1000000, rate: 6, years: 30, freq: 'weekly', type: 'pi' }).payment;
  const f = C.repayment({ amount: 1000000, rate: 6, years: 30, freq: 'fortnightly', type: 'pi' }).payment;
  near(w, m * 12 / 52, m * 12 / 52 * 0.01);
  near(f, m * 12 / 26, m * 12 / 26 * 0.01);
});

test('repayment: closed form matches period simulation to the cent', () => {
  for (const f of ['monthly', 'fortnightly', 'weekly']) {
    const ppy = C.FREQ[f];
    const p = C.pmt(750000, 5.5, 27, ppy);
    const s = C.simulate({ principal: 750000, ratePct: 5.5, ppy, payment: p });
    assert.equal(s.periods, 27 * ppy, f + ' periods');
    near(s.balance, 0, 0.01, f + ' ends at zero');
  }
});

test('repayment: validation', () => {
  assert.equal(C.repayment({ amount: -5, rate: 6, years: 30, freq: 'monthly', type: 'pi' }).ok, false);
  assert.equal(C.repayment({ amount: 500000, rate: NaN, years: 30, freq: 'monthly', type: 'pi' }).ok, false);
  assert.equal(C.repayment({ amount: 500000, rate: 6, years: 0, freq: 'monthly', type: 'pi' }).ok, false);
  assert.equal(C.repayment({ amount: 500000, rate: 6, years: 30, freq: 'daily', type: 'pi' }).ok, false);
  assert.equal(C.repayment({ amount: 500000, rate: 99, years: 30, freq: 'monthly', type: 'pi' }).ok, false);
  assert.equal(C.repayment({ amount: '500000', rate: 6, years: 30, freq: 'monthly', type: 'pi' }).ok, false, 'strings rejected, UI must parse');
});

/* ---------- stress test ---------- */

test('stressTest: +0 row equals base, rows rise with rate', () => {
  const s = C.stressTest({ amount: 1000000, rate: 6, years: 30, freq: 'monthly', type: 'pi' });
  assert.ok(s.ok);
  near(s.rows[0].change, 0, 1e-9);
  near(s.rows[1].payment, C.pmt(1000000, 7, 30, 12), 1e-9);
  near(s.rows[3].payment, C.pmt(1000000, 9, 30, 12), 1e-9);
  for (let i = 1; i < s.rows.length; i++) assert.ok(s.rows[i].payment > s.rows[i - 1].payment);
  near(s.rows[1].change, 5995.5051 * 0 + C.pmt(1000000, 7, 30, 12) - 5995.5051, 0.001);
});

test('stressTest: rate bump beyond 30 percent is flagged not thrown', () => {
  const s = C.stressTest({ amount: 500000, rate: 29, years: 30, freq: 'monthly', type: 'pi' }, [0, 3]);
  assert.equal(s.rows[1].ok, false);
});

/* ---------- extra repayments ---------- */

test('extraRepayments: zero extra changes nothing', () => {
  const r = C.extraRepayments({ amount: 600000, rate: 6, years: 30, extra: 0, lump: 0 });
  assert.equal(r.periodsSaved, 0);
  near(r.interestSaved, 0, 0.01);
  near(r.base.interest, 3597.3031 * 360 - 600000, 0.5);
});

test('extraRepayments: extra shortens the term and saves interest', () => {
  const r = C.extraRepayments({ amount: 600000, rate: 6, years: 30, extra: 500, lump: 0 });
  assert.ok(r.ok && r.periodsSaved > 60 && r.interestSaved > 100000, JSON.stringify({ p: r.periodsSaved, i: r.interestSaved }));
  assert.ok(r.withExtra.cleared);
  near(r.withExtra.paid, 600000 + r.withExtra.interest, 0.01, 'paid = principal + interest');
});

test('extraRepayments: independent hand check of the first period', () => {
  // $600k at 6%: month one interest is exactly 3000. Payment 3597.3031 so balance falls by 597.3031 + extra.
  const s = C.simulate({ principal: 600000, ratePct: 6, ppy: 12, payment: 3597.3031, extra: 500, maxPeriods: 1 });
  near(s.balance, 600000 - 597.3031 - 500, 1e-6);
  near(s.interest, 3000, 1e-9);
});

test('extraRepayments: lump sum equal to loan is rejected, big extra clears fast', () => {
  assert.equal(C.extraRepayments({ amount: 100000, rate: 6, years: 30, extra: 0, lump: 100000 }).ok, false);
  const r = C.extraRepayments({ amount: 100000, rate: 6, years: 30, extra: 100000, lump: 0 });
  assert.equal(r.withExtra.periods, 1);
});

test('extraForTarget: required extra reproduces the target term', () => {
  const t = C.extraForTarget({ amount: 600000, rate: 6, years: 30, targetYears: 20 });
  assert.ok(t.ok);
  const s = C.simulate({ principal: 600000, ratePct: 6, ppy: 12, payment: t.currentPayment, extra: t.extraPerMonth });
  assert.equal(s.periods, 240);
  near(t.requiredPayment, C.pmt(600000, 6, 20, 12), 1e-9);
  assert.equal(C.extraForTarget({ amount: 600000, rate: 6, years: 20, targetYears: 25 }).ok, false);
});

/* ---------- offset ---------- */

test('offset: zero offset changes nothing', () => {
  const r = C.offsetBenefit({ amount: 600000, rate: 6, years: 30, offset: 0, offsetAdd: 0 });
  assert.equal(r.periodsSaved, 0);
  near(r.interestSaved, 0, 0.01);
});

test('offset: first year saving matches hand calculation for a static 50k offset', () => {
  // 50000 x 0.5% = 250 a month, so 3000 in year one. The repayment stays the same, so the extra goes to principal and the saving compounds a little above 3000.
  const r = C.offsetBenefit({ amount: 600000, rate: 6, years: 30, offset: 50000, offsetAdd: 0 });
  assert.ok(r.firstYearSaved >= 3000 && r.firstYearSaved < 3200, 'first year saved ' + r.firstYearSaved);
  // Independent loop written separately from the engine
  let bal = 600000, bal2 = 600000, i1 = 0, i2 = 0;
  const pay = 3597.3031;
  for (let m = 0; m < 12; m++) {
    const a = bal * 0.005, b = (bal2 - 50000) * 0.005;
    i1 += a; i2 += b; bal = bal + a - pay; bal2 = bal2 + b - pay;
  }
  near(r.firstYearSaved, i1 - i2, 0.01, 'matches independent loop');
  assert.ok(r.periodsSaved > 40, 'periods saved ' + r.periodsSaved);
  assert.ok(r.interestSaved > 50000);
});

test('offset: offset at or above balance zeroes interest and the loan still clears on schedule or sooner', () => {
  const r = C.offsetBenefit({ amount: 200000, rate: 6, years: 30, offset: 500000, offsetAdd: 0 });
  assert.equal(r.offsetExceedsLoan, true);
  near(r.withOffset.interest, 0, 1e-6);
  assert.ok(r.withOffset.periods <= 360 && r.withOffset.cleared);
});

test('offset: bigger offset never saves less (monotonic)', () => {
  let prev = -1;
  for (const o of [0, 10000, 25000, 50000, 100000, 300000]) {
    const r = C.offsetBenefit({ amount: 600000, rate: 6, years: 30, offset: o, offsetAdd: 0 });
    assert.ok(r.interestSaved >= prev - 1e-9);
    prev = r.interestSaved;
  }
});

/* ---------- refinance ---------- */

test('refinance: same rate and term saves nothing and costs the fees', () => {
  const r = C.refinance({ balance: 500000, currentRate: 6, newRate: 6, remainingYears: 25, newYears: 25, costs: 800, cashback: 0 });
  near(r.monthlySaving, 0, 1e-9);
  near(r.totalSaving, -800, 1e-6);
  assert.equal(r.breakEvenMonths, null, 'no saving means no break-even');
});

test('refinance: break-even = net costs / monthly saving', () => {
  const r = C.refinance({ balance: 500000, currentRate: 6.5, newRate: 5.5, remainingYears: 25, newYears: 25, costs: 1200, cashback: 0 });
  const sav = C.pmt(500000, 6.5, 25, 12) - C.pmt(500000, 5.5, 25, 12);
  near(r.monthlySaving, sav, 1e-9);
  near(r.breakEvenMonths, 1200 / sav, 1e-9);
  near(r.totalSaving, sav * 300 - 1200, 1e-6);
});

test('refinance: cashback above costs gives instant break-even', () => {
  const r = C.refinance({ balance: 500000, currentRate: 6.5, newRate: 6.0, remainingYears: 25, newYears: 25, costs: 500, cashback: 2000 });
  assert.equal(r.breakEvenMonths, 0);
  assert.ok(r.upfrontNet < 0);
});

test('refinance: longer new term lowers repayment but is flagged when total interest rises', () => {
  const r = C.refinance({ balance: 500000, currentRate: 6.0, newRate: 5.9, remainingYears: 20, newYears: 30, costs: 0, cashback: 0 });
  assert.ok(r.monthlySaving > 0);
  assert.ok(r.newInterest > r.currentInterest);
  assert.equal(r.cheaperOnlyByLongerTerm, true);
});

test('refinance: higher new rate gives negative saving and no break-even', () => {
  const r = C.refinance({ balance: 500000, currentRate: 5, newRate: 6, remainingYears: 25, newYears: 25, costs: 1000, cashback: 0 });
  assert.ok(r.monthlySaving < 0);
  assert.equal(r.breakEvenMonths, null);
});

/* ---------- interest only vs P&I ---------- */

test('IO vs PI: hand check on $1m, 6%, 5 year IO, 30 year term', () => {
  const r = C.interestOnlyVsPI({ amount: 1000000, rate: 6, ioRate: 6, years: 30, ioYears: 5 });
  near(r.ioPayment, 5000, 1e-9);
  near(r.piPayment, 5995.5051, 0.001);
  near(r.afterPayment, C.pmt(1000000, 6, 25, 12), 1e-9);
  near(r.afterPayment, 6443.01, 0.01, '25y repayment on the full $1m');
  near(r.piTotalInterest, 5995.5051 * 360 - 1000000, 0.5);
  near(r.ioTotalInterest, 5000 * 60 + C.pmt(1000000, 6, 25, 12) * 300 - 1000000, 1e-6);
  assert.ok(r.extraInterest > 0, 'IO then PI costs more interest than PI throughout');
  assert.ok(r.paymentJump > 0);
  assert.equal(r.balanceAtReversion, 1000000);
});

test('IO vs PI: higher IO rate raises the IO repayment and total interest', () => {
  const a = C.interestOnlyVsPI({ amount: 1000000, rate: 6, ioRate: 6, years: 30, ioYears: 5 });
  const b = C.interestOnlyVsPI({ amount: 1000000, rate: 6, ioRate: 6.5, years: 30, ioYears: 5 });
  assert.ok(b.ioPayment > a.ioPayment && b.ioTotalInterest > a.ioTotalInterest);
});

test('IO vs PI: IO period must be shorter than term', () => {
  assert.equal(C.interestOnlyVsPI({ amount: 500000, rate: 6, ioRate: 6, years: 5, ioYears: 5 }).ok, false);
  assert.equal(C.interestOnlyVsPI({ amount: 500000, rate: 6, ioRate: 6, years: 30, ioYears: 11 }).ok, false);
});

/* ---------- deposit goal ---------- */

test('deposit: zero interest is straight division', () => {
  const r = C.depositGoal({ mode: 'time', price: 800000, depositPct: 20, saved: 10000, monthly: 2000, rate: 0 });
  near(r.goal, 160000, 1e-9);
  assert.equal(r.months, 75); // (160000-10000)/2000
  const m = C.depositGoal({ mode: 'monthly', price: 800000, depositPct: 20, saved: 10000, months: 60, rate: 0 });
  near(m.monthlyNeeded, 2500, 1e-9);
});

test('deposit: time and monthly modes are inverses', () => {
  const m = C.depositGoal({ mode: 'monthly', price: 800000, depositPct: 10, saved: 20000, months: 48, rate: 4.5 });
  const t = C.depositGoal({ mode: 'time', price: 800000, depositPct: 10, saved: 20000, monthly: m.monthlyNeeded, rate: 4.5 });
  assert.equal(t.months, 48);
  near(m.finalBalance, 80000, 0.01);
});

test('deposit: already there, never there, interest only', () => {
  assert.equal(C.depositGoal({ mode: 'time', price: 500000, depositPct: 10, saved: 60000, monthly: 0, rate: 3 }).months, 0);
  const none = C.depositGoal({ mode: 'time', price: 500000, depositPct: 10, saved: 0, monthly: 0, rate: 3 });
  assert.equal(none.reached, false);
  const g = C.depositGoal({ mode: 'time', price: 500000, depositPct: 10, saved: 10000, monthly: 0, rate: 5 });
  assert.ok(g.reached && g.months > 100, 'interest alone eventually gets there');
  assert.equal(C.depositGoal({ mode: 'monthly', price: 500000, depositPct: 10, saved: 60000, months: 12, rate: 3 }).monthlyNeeded, 0);
});

test('deposit: independent month-by-month check', () => {
  const t = C.depositGoal({ mode: 'time', price: 700000, depositPct: 15, saved: 15000, monthly: 1800, rate: 4 });
  let bal = 15000, n = 0;
  while (bal < 105000 && n < 5000) { bal = bal * (1 + 0.04 / 12) + 1800; n++; }
  assert.equal(t.months, n);
});

/* ---------- fuzz: invariants across thousands of random inputs ---------- */

test('fuzz: repayment invariants (1500 cases)', () => {
  for (let k = 0; k < 1500; k++) {
    const inp = { amount: Math.round(between(20000, 5e6)), rate: Math.round(between(0, 15) * 100) / 100, years: Math.round(between(1, 40)), freq: ['monthly', 'fortnightly', 'weekly'][Math.floor(R() * 3)], type: 'pi' };
    const r = C.repayment(inp);
    assert.ok(r.ok, JSON.stringify(inp));
    assert.ok(r.payment > 0 && isFinite(r.payment), JSON.stringify(inp));
    near(r.totalPaid - inp.amount, r.totalInterest, 1e-4, JSON.stringify(inp));
    assert.ok(r.totalInterest >= -1e-6, JSON.stringify(inp));
    const s = C.simulate({ principal: inp.amount, ratePct: inp.rate, ppy: C.FREQ[inp.freq], payment: r.payment });
    near(s.balance, 0, 0.05, JSON.stringify(inp));
    assert.ok(Math.abs(s.periods - r.periods) <= 1, JSON.stringify(inp));
  }
});

test('fuzz: extra repayments and offset never cost more than the base (1000 cases)', () => {
  for (let k = 0; k < 1000; k++) {
    const base = { amount: Math.round(between(100000, 3e6)), rate: Math.round(between(0.5, 12) * 100) / 100, years: Math.round(between(5, 40)) };
    const e = C.extraRepayments(Object.assign({ extra: Math.round(between(0, 3000)), lump: Math.round(between(0, base.amount * 0.5)) }, base));
    assert.ok(e.ok);
    assert.ok(e.periodsSaved >= 0 && e.interestSaved >= -1e-6, JSON.stringify(base));
    assert.ok(e.withExtra.cleared && e.base.cleared);
    const o = C.offsetBenefit(Object.assign({ offset: Math.round(between(0, base.amount * 1.2)), offsetAdd: Math.round(between(0, 1000)) }, base));
    assert.ok(o.ok);
    assert.ok(o.periodsSaved >= 0 && o.interestSaved >= -1e-6, JSON.stringify(base));
    assert.ok(o.withOffset.cleared);
  }
});

test('fuzz: refinance, IO vs PI and deposit never return NaN or Infinity (1500 cases)', () => {
  const finite = (o) => Object.values(o).every((v) => v === null || typeof v === 'boolean' || typeof v === 'string' || typeof v === 'object' || isFinite(v));
  for (let k = 0; k < 500; k++) {
    const r = C.refinance({ balance: between(50000, 3e6), currentRate: between(0, 12), newRate: between(0, 12), remainingYears: Math.round(between(1, 35)), newYears: Math.round(between(1, 35)), costs: between(0, 5000), cashback: between(0, 5000) });
    assert.ok(r.ok && finite(r), JSON.stringify(r));
    const y = Math.round(between(2, 40));
    const io = C.interestOnlyVsPI({ amount: between(50000, 3e6), rate: between(0.1, 12), ioRate: between(0.1, 12), years: y, ioYears: Math.min(y - 1, Math.round(between(1, 10))) });
    assert.ok(io.ok && finite(io), JSON.stringify(io));
    const d = C.depositGoal({ mode: R() < 0.5 ? 'time' : 'monthly', price: between(100000, 3e6), depositPct: between(1, 40), saved: between(0, 200000), monthly: between(0, 5000), months: Math.round(between(1, 240)), rate: between(0, 8) });
    assert.ok(d.ok && finite(d), JSON.stringify(d));
  }
});
