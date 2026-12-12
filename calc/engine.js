/*
 * DFS calculator engine. Pure functions, no DOM, no network.
 * One source file. build_pages.py inlines it into every calculator page,
 * and calc/tests/ runs the same file under Node.
 *
 * Conventions
 *  - Money is in dollars as plain numbers. Rates are annual percentages (6 means 6%).
 *  - Interest accrues per period at annualRate / periodsPerYear (the common lender method).
 *  - Repayments are paid at the end of each period. Results are estimates only.
 *  - Nothing here rounds. The UI rounds for display.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DFSCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FREQ = { monthly: 12, fortnightly: 26, weekly: 52 };
  var EPS = 0.005; // half a cent: treat a balance below this as paid off
  var MAX_YEARS = 100; // simulation guard

  function isNum(x) { return typeof x === 'number' && isFinite(x); }

  function check(rules, input) {
    var errors = [];
    Object.keys(rules).forEach(function (k) {
      var r = rules[k];
      var v = input[k];
      if (!isNum(v)) { errors.push(r.label + ' needs a number.'); return; }
      if (v < r.min) errors.push(r.label + ' must be at least ' + r.min + '.');
      if (v > r.max) errors.push(r.label + ' must be at most ' + r.max + '.');
    });
    return errors;
  }

  var R = {
    amount: { label: 'Loan amount', min: 1000, max: 50000000 },
    rate: { label: 'Interest rate', min: 0, max: 30 },
    years: { label: 'Loan term', min: 1, max: 40 }
  };

  /* ---------- core maths ---------- */

  // Principal and interest repayment per period for a fully amortising loan.
  function pmt(principal, ratePct, years, ppy) {
    var n = Math.round(years * ppy);
    if (n <= 0) return principal;
    var r = ratePct / 100 / ppy;
    if (r === 0) return principal / n;
    return (principal * r) / (1 - Math.pow(1 + r, -n));
  }

  // Interest only repayment per period.
  function ioPmt(principal, ratePct, ppy) {
    return (principal * ratePct) / 100 / ppy;
  }

  /*
   * Period by period simulation.
   *  payment    base repayment per period
   *  extra      added to every period
   *  lump       one-off payment at the start
   *  offset     starting offset balance, offsetAdd added at the end of each period
   * Interest is charged on (balance - offset). Offset cannot exceed the balance.
   */
  function simulate(o) {
    var ppy = o.ppy;
    var r = o.ratePct / 100 / ppy;
    var maxP = o.maxPeriods || MAX_YEARS * ppy;
    var bal = Math.max(0, o.principal - (o.lump || 0));
    var paid = Math.min(o.principal, o.lump || 0);
    var off = o.offset || 0;
    var offAdd = o.offsetAdd || 0;
    var pay = (o.payment || 0) + (o.extra || 0);
    var n = 0, interest = 0, peak = bal;
    var series = o.series ? [bal] : null;
    while (bal > EPS && n < maxP) {
      var eff = Math.max(0, bal - Math.min(off, bal));
      var i = eff * r;
      var p = pay;
      if (p >= bal + i) { p = bal + i; bal = 0; }
      else { bal = bal + i - p; }
      interest += i;
      paid += p;
      n++;
      off += offAdd;
      if (bal > peak) peak = bal;
      if (series) series.push(bal);
      if (bal > o.principal * 5) break; // repayment too small to ever clear the loan
    }
    return { periods: n, interest: interest, paid: paid, balance: bal, cleared: bal <= EPS, series: series };
  }

  /* ---------- 1. Repayment calculator and rate stress test ---------- */

  function repayment(inp) {
    var errors = check({ amount: R.amount, rate: R.rate, years: R.years }, { amount: inp.amount, rate: inp.rate, years: inp.years });
    var ppy = FREQ[inp.freq];
    if (!ppy) errors.push('Choose a repayment frequency.');
    if (inp.type !== 'pi' && inp.type !== 'io') errors.push('Choose principal and interest or interest only.');
    if (errors.length) return { ok: false, errors: errors };

    var n = Math.round(inp.years * ppy);
    var payment, totalPaid, totalInterest;
    if (inp.type === 'io') {
      payment = ioPmt(inp.amount, inp.rate, ppy);
      totalInterest = payment * n;
      totalPaid = totalInterest; // principal is still owing at the end of the interest only term
    } else {
      payment = pmt(inp.amount, inp.rate, inp.years, ppy);
      totalPaid = payment * n;
      totalInterest = totalPaid - inp.amount;
    }
    var monthly = inp.type === 'io' ? ioPmt(inp.amount, inp.rate, 12) : pmt(inp.amount, inp.rate, inp.years, 12);
    return {
      ok: true, errors: [], ppy: ppy, periods: n, payment: payment, monthly: monthly,
      totalPaid: totalPaid, totalInterest: totalInterest,
      principalShare: inp.type === 'io' ? 0 : inp.amount / totalPaid,
      balanceAtEnd: inp.type === 'io' ? inp.amount : 0
    };
  }

  // Repayment at the same rate plus each bump, same loan, same term, from the start.
  function stressTest(inp, bumps) {
    bumps = bumps || [0, 1, 2, 3];
    var base = repayment(inp);
    if (!base.ok) return base;
    var rows = bumps.map(function (b) {
      var r = repayment({ amount: inp.amount, rate: inp.rate + b, years: inp.years, freq: inp.freq, type: inp.type });
      return {
        bump: b, ratePct: inp.rate + b, ok: r.ok,
        payment: r.ok ? r.payment : null,
        monthly: r.ok ? r.monthly : null,
        change: r.ok ? r.payment - base.payment : null,
        changePct: r.ok && base.payment > 0 ? (r.payment / base.payment - 1) * 100 : null
      };
    });
    return { ok: true, errors: [], base: base, rows: rows };
  }

  /* ---------- 2. Extra repayments and term reducer (monthly) ---------- */

  function extraRepayments(inp) {
    var rules = { amount: R.amount, rate: R.rate, years: R.years,
      extra: { label: 'Extra repayment', min: 0, max: 10000000 },
      lump: { label: 'One-off lump sum', min: 0, max: 50000000 } };
    var errors = check(rules, inp);
    if (!errors.length && inp.lump >= inp.amount) errors.push('The one-off lump sum is at least the loan amount, so the loan is already cleared.');
    if (errors.length) return { ok: false, errors: errors };

    var ppy = 12;
    var pay = pmt(inp.amount, inp.rate, inp.years, ppy);
    var base = simulate({ principal: inp.amount, ratePct: inp.rate, ppy: ppy, payment: pay });
    var withX = simulate({ principal: inp.amount, ratePct: inp.rate, ppy: ppy, payment: pay, extra: inp.extra, lump: inp.lump });
    return {
      ok: true, errors: [], payment: pay, newPayment: pay + inp.extra,
      base: base, withExtra: withX,
      periodsSaved: base.periods - withX.periods,
      interestSaved: base.interest - withX.interest,
      baseTotalPaid: base.paid, newTotalPaid: withX.paid
    };
  }

  // Extra per month needed to clear the loan in targetYears. Exact: the repayment for the shorter term minus the current one.
  function extraForTarget(inp) {
    var errors = check({ amount: R.amount, rate: R.rate, years: R.years, target: { label: 'Target term', min: 1, max: 40 } },
      { amount: inp.amount, rate: inp.rate, years: inp.years, target: inp.targetYears });
    if (!errors.length && inp.targetYears >= inp.years) errors.push('The target term must be shorter than the current term.');
    if (errors.length) return { ok: false, errors: errors };
    var cur = pmt(inp.amount, inp.rate, inp.years, 12);
    var need = pmt(inp.amount, inp.rate, inp.targetYears, 12);
    var curInt = cur * Math.round(inp.years * 12) - inp.amount;
    var newInt = need * Math.round(inp.targetYears * 12) - inp.amount;
    return { ok: true, errors: [], currentPayment: cur, requiredPayment: need, extraPerMonth: need - cur, interestSaved: curInt - newInt };
  }

  /* ---------- 3. Offset account benefit (monthly) ---------- */

  function offsetBenefit(inp) {
    var rules = { amount: R.amount, rate: R.rate, years: R.years,
      offset: { label: 'Offset balance', min: 0, max: 50000000 },
      offsetAdd: { label: 'Monthly offset top-up', min: 0, max: 10000000 } };
    var errors = check(rules, inp);
    if (errors.length) return { ok: false, errors: errors };
    var ppy = 12;
    var pay = pmt(inp.amount, inp.rate, inp.years, ppy);
    var base = simulate({ principal: inp.amount, ratePct: inp.rate, ppy: ppy, payment: pay });
    var withO = simulate({ principal: inp.amount, ratePct: inp.rate, ppy: ppy, payment: pay, offset: inp.offset, offsetAdd: inp.offsetAdd });
    // First-year saving, useful when the offset balance is static.
    var firstYearBase = simulate({ principal: inp.amount, ratePct: inp.rate, ppy: ppy, payment: pay, maxPeriods: 12 });
    var firstYearOff = simulate({ principal: inp.amount, ratePct: inp.rate, ppy: ppy, payment: pay, offset: inp.offset, offsetAdd: inp.offsetAdd, maxPeriods: 12 });
    return {
      ok: true, errors: [], payment: pay, base: base, withOffset: withO,
      periodsSaved: base.periods - withO.periods,
      interestSaved: base.interest - withO.interest,
      firstYearSaved: firstYearBase.interest - firstYearOff.interest,
      offsetExceedsLoan: inp.offset > inp.amount,
      // Interest avoided in year one as a share of that year's interest, a plain-language "effective" benefit.
      firstYearSavedPct: firstYearBase.interest > 0 ? (firstYearBase.interest - firstYearOff.interest) / firstYearBase.interest * 100 : 0
    };
  }

  /* ---------- 4. Refinance savings (monthly) ---------- */

  function refinance(inp) {
    var rules = {
      balance: { label: 'Loan balance', min: 1000, max: 50000000 },
      currentRate: R.rate, newRate: R.rate,
      remainingYears: R.years, newYears: R.years,
      costs: { label: 'Switching costs', min: 0, max: 1000000 },
      cashback: { label: 'Cashback', min: 0, max: 1000000 }
    };
    var errors = check(rules, inp);
    if (errors.length) return { ok: false, errors: errors };
    var ppy = 12;
    var curPay = pmt(inp.balance, inp.currentRate, inp.remainingYears, ppy);
    var newPay = pmt(inp.balance, inp.newRate, inp.newYears, ppy);
    var curN = Math.round(inp.remainingYears * ppy), newN = Math.round(inp.newYears * ppy);
    var curTotal = curPay * curN, newTotal = newPay * newN;
    var curInt = curTotal - inp.balance, newInt = newTotal - inp.balance;
    var upfront = inp.costs - inp.cashback; // net cost paid now, negative means net cash in
    var monthlySaving = curPay - newPay;
    var breakEven = null;
    if (upfront <= 0) breakEven = 0;
    else if (monthlySaving > 0) breakEven = upfront / monthlySaving;
    var totalSaving = curTotal - (newTotal + upfront);
    var longerTerm = newN > curN;
    return {
      ok: true, errors: [], currentPayment: curPay, newPayment: newPay, monthlySaving: monthlySaving,
      currentInterest: curInt, newInterest: newInt, interestDifference: curInt - newInt,
      upfrontNet: upfront, breakEvenMonths: breakEven, totalSaving: totalSaving,
      longerTerm: longerTerm,
      // true when the new loan only looks cheaper because it runs longer than the old one
      cheaperOnlyByLongerTerm: longerTerm && monthlySaving > 0 && newInt > curInt
    };
  }

  /* ---------- 5. Interest only vs principal and interest (monthly) ---------- */

  function interestOnlyVsPI(inp) {
    var rules = { amount: R.amount, rate: R.rate, ioRate: R.rate, years: R.years, ioYears: { label: 'Interest only period', min: 1, max: 10 } };
    var errors = check(rules, inp);
    if (!errors.length && inp.ioYears >= inp.years) errors.push('The interest only period must be shorter than the loan term.');
    if (errors.length) return { ok: false, errors: errors };
    var ppy = 12;
    var N = Math.round(inp.years * ppy), nIO = Math.round(inp.ioYears * ppy);
    var piPay = pmt(inp.amount, inp.rate, inp.years, ppy);
    var piTotal = piPay * N, piInt = piTotal - inp.amount;
    var ioPay = ioPmt(inp.amount, inp.ioRate, ppy);
    var afterYears = inp.years - inp.ioYears;
    var afterPay = pmt(inp.amount, inp.rate, afterYears, ppy); // loan reverts to P&I at the P&I rate, same balance, shorter term
    var ioTotal = ioPay * nIO + afterPay * (N - nIO);
    var ioInt = ioTotal - inp.amount;
    return {
      ok: true, errors: [], piPayment: piPay, ioPayment: ioPay, afterPayment: afterPay,
      paymentJump: afterPay - ioPay, paymentJumpVsPI: afterPay - piPay,
      piTotalInterest: piInt, ioTotalInterest: ioInt, extraInterest: ioInt - piInt,
      ioMonthlyDifference: piPay - ioPay,
      balanceAtReversion: inp.amount, // no principal repaid during the interest only period
      afterYears: afterYears
    };
  }

  /* ---------- 6. Deposit savings goal (monthly) ---------- */

  // Savings earn interest at annualRate/12, deposits land at the end of each month.
  function fv(start, monthly, ratePct, n) {
    var i = ratePct / 100 / 12;
    if (i === 0) return start + monthly * n;
    var g = Math.pow(1 + i, n);
    return start * g + monthly * ((g - 1) / i);
  }

  function depositGoal(inp) {
    var rules = {
      price: { label: 'Property price', min: 10000, max: 100000000 },
      depositPct: { label: 'Deposit percentage', min: 1, max: 100 },
      saved: { label: 'Savings so far', min: 0, max: 100000000 },
      rate: { label: 'Savings interest rate', min: 0, max: 20 }
    };
    var errors = check(rules, inp);
    if (inp.mode === 'monthly') {
      errors = errors.concat(check({ months: { label: 'Months to save', min: 1, max: 600 } }, { months: inp.months }));
    } else if (inp.mode === 'time') {
      errors = errors.concat(check({ monthly: { label: 'Monthly saving', min: 0, max: 100000000 } }, { monthly: inp.monthly }));
    } else errors.push('Choose a saving mode.');
    if (errors.length) return { ok: false, errors: errors };

    var goal = inp.price * inp.depositPct / 100;
    var i = inp.rate / 100 / 12;
    var out = { ok: true, errors: [], goal: goal, loanNeeded: inp.price - goal, mode: inp.mode };

    if (inp.mode === 'time') {
      if (inp.saved >= goal) { out.months = 0; out.reached = true; out.interestEarned = 0; out.totalContributed = 0; return out; }
      if (inp.monthly <= 0 && i === 0) { out.reached = false; out.months = null; return out; }
      if (inp.monthly <= 0 && i > 0) {
        // growth from interest alone
        out.months = Math.ceil(Math.log(goal / inp.saved) / Math.log(1 + i) - 1e-9);
        if (!isFinite(out.months) || inp.saved <= 0) { out.reached = false; out.months = null; return out; }
      } else {
        var n = i === 0 ? (goal - inp.saved) / inp.monthly
          : Math.log((goal * i + inp.monthly) / (inp.saved * i + inp.monthly)) / Math.log(1 + i);
        out.months = Math.ceil(n - 1e-9);
      }
      if (out.months > 1200) { out.reached = false; out.months = null; return out; }
      out.reached = true;
      out.totalContributed = inp.monthly * out.months;
      out.finalBalance = fv(inp.saved, inp.monthly, inp.rate, out.months);
      out.interestEarned = out.finalBalance - inp.saved - out.totalContributed;
      return out;
    }

    // mode === 'monthly': saving needed each month to hit the goal in inp.months
    var nM = Math.round(inp.months);
    if (inp.saved >= goal) { out.monthlyNeeded = 0; out.reached = true; return out; }
    var g = Math.pow(1 + i, nM);
    var need = i === 0 ? (goal - inp.saved) / nM : (goal - inp.saved * g) * i / (g - 1);
    out.monthlyNeeded = Math.max(0, need);
    out.totalContributed = out.monthlyNeeded * nM;
    out.finalBalance = fv(inp.saved, out.monthlyNeeded, inp.rate, nM);
    out.interestEarned = out.finalBalance - inp.saved - out.totalContributed;
    out.reached = true;
    return out;
  }

  /* ---------- helpers for display ---------- */

  function splitPeriods(periods, ppy) {
    var months = ppy === 12 ? periods : Math.round(periods / ppy * 12);
    return { years: Math.floor(months / 12), months: months % 12, totalMonths: months };
  }

  return {
    FREQ: FREQ, pmt: pmt, ioPmt: ioPmt, simulate: simulate, fv: fv, splitPeriods: splitPeriods,
    repayment: repayment, stressTest: stressTest, extraRepayments: extraRepayments, extraForTarget: extraForTarget,
    offsetBenefit: offsetBenefit, refinance: refinance, interestOnlyVsPI: interestOnlyVsPI, depositGoal: depositGoal
  };
});
