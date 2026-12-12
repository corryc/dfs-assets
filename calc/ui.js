/*
 * DFS calculator UI. Mounts into <div class="dfs-calc" data-calc="ID" data-preset='{"amount":1000000}'>.
 * Needs DFSCalc (engine.js) loaded first. No network calls. Nothing the visitor types leaves the page
 * unless they press the enquiry button and submit the form themselves.
 */
(function () {
  'use strict';
  var C = window.DFSCalc;
  if (!C) return;

  var AUD0 = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });
  var AUD2 = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var NUM1 = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 });
  var NUM2 = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 2 });
  var INT = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 });

  function money(x) { return AUD0.format(Math.round(x)); }
  function money2(x) { return AUD2.format(x); }
  function pct(x) { return NUM2.format(x) + '%'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // Accepts "$1,000,000", "1 000 000", "6.25%", "1m" is not accepted on purpose. Returns NaN when unusable.
  function parseNum(s) {
    if (typeof s === 'number') return s;
    var t = String(s == null ? '' : s).replace(/[\s,$%]/g, '');
    if (t === '' || !/^-?\d*\.?\d+$/.test(t)) return NaN;
    return parseFloat(t);
  }

  function lengthText(periods, ppy) {
    var p = C.splitPeriods(periods, ppy);
    var parts = [];
    if (p.years) parts.push(p.years + (p.years === 1 ? ' year' : ' years'));
    if (p.months || !p.years) parts.push(p.months + (p.months === 1 ? ' month' : ' months'));
    return parts.join(' ');
  }

  function monthsText(totalMonths) {
    return lengthText(totalMonths, 12);
  }

  /* ---------- field helpers ---------- */
  var F = {
    amount: { key: 'amount', label: 'Loan amount', kind: 'money', def: 600000 },
    rate: { key: 'rate', label: 'Interest rate (% a year)', kind: 'pct', def: 6, step: '0.01' },
    years: { key: 'years', label: 'Loan term (years)', kind: 'num', def: 30 }
  };
  function fld(base, over) { var o = {}; Object.keys(base).forEach(function (k) { o[k] = base[k]; }); Object.keys(over || {}).forEach(function (k) { o[k] = over[k]; }); return o; }

  var DISCLAIMER = 'Estimates only. Results depend on the figures you enter and on how your lender calculates interest and repayments. They do not include fees, rate changes or lender policy, and are not credit advice or a quote.';

  /* ---------- the six calculators ---------- */
  var CALCS = {};

  CALCS.repayment = {
    name: 'Mortgage repayment calculator',
    fields: [
      fld(F.amount, { def: 750000 }), F.rate, F.years,
      { key: 'freq', label: 'Repayment frequency', kind: 'select', def: 'monthly', options: [['monthly', 'Monthly'], ['fortnightly', 'Fortnightly'], ['weekly', 'Weekly']] },
      { key: 'type', label: 'Repayment type', kind: 'select', def: 'pi', options: [['pi', 'Principal and interest'], ['io', 'Interest only']] }
    ],
    run: function (v) { return C.repayment(v); },
    render: function (r, v) {
      var per = { monthly: 'month', fortnightly: 'fortnight', weekly: 'week' }[v.freq];
      var html = hero('Estimated repayment per ' + per, money2(r.payment));
      html += rows([
        v.freq !== 'monthly' ? ['Monthly equivalent', money2(r.monthly)] : null,
        ['Total interest over the term', money(r.totalInterest)],
        ['Total repaid', money(r.totalPaid)],
        v.type === 'io' ? ['Balance still owing at end of term', money(r.balanceAtEnd)] : ['Share of repayments that is principal', NUM1.format(r.principalShare * 100) + '%']
      ]);
      var s = C.stressTest(v);
      if (s.ok) {
        html += '<h3 class="dfs-calc-sub">Rate rise check</h3><p class="dfs-calc-note">Repayment if the rate were higher from day one, same loan and term.</p><table class="dfs-calc-table"><thead><tr><th>Rate</th><th>Repayment</th><th>Change</th></tr></thead><tbody>';
        s.rows.forEach(function (x) {
          if (!x.ok) { html += '<tr><td>' + pct(x.ratePct) + '</td><td colspan="2">Outside the calculator range</td></tr>'; return; }
          html += '<tr><td>' + pct(x.ratePct) + (x.bump ? ' (+' + x.bump + ')' : ' (now)') + '</td><td>' + money(x.payment) + '</td><td>' + (x.bump ? '+' + money(x.change) + ' (+' + NUM1.format(x.changePct) + '%)' : '-') + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      return html;
    },
    summary: function (r, v) {
      return 'Repayment calculator: ' + money(v.amount) + ' at ' + pct(v.rate) + ' over ' + v.years + ' years, ' + v.freq + ', ' + (v.type === 'io' ? 'interest only' : 'principal and interest') + '. Estimated repayment ' + money2(r.payment) + '.';
    },
    loanType: function (v) { return 'Home loan'; },
    loanAmount: function (v) { return v.amount; }
  };

  CALCS.extra = {
    name: 'Extra repayments calculator',
    fields: [
      fld(F.amount, { label: 'Current loan balance' }), F.rate,
      fld(F.years, { label: 'Years remaining on the loan' }),
      { key: 'extra', label: 'Extra repayment each month', kind: 'money', def: 500 },
      { key: 'lump', label: 'One-off lump sum paid now', kind: 'money', def: 0 },
      { key: 'targetYears', label: 'Optional: target years until the loan ends', kind: 'num', def: 20, optional: true }
    ],
    run: function (v) {
      var r = C.extraRepayments(v);
      if (!r.ok) return r;
      if (isFinite(v.targetYears)) r.target = C.extraForTarget({ amount: v.amount, rate: v.rate, years: v.years, targetYears: v.targetYears });
      return r;
    },
    render: function (r, v) {
      var html = hero('Estimated interest saved', money(r.interestSaved));
      html += rows([
        ['Time taken off the loan', monthsText(r.periodsSaved)],
        ['New loan length', lengthText(r.withExtra.periods, 12)],
        ['Required repayment now', money2(r.payment) + ' a month'],
        ['Repayment including extra', money2(r.newPayment) + ' a month'],
        ['Total interest, no extra', money(r.base.interest)],
        ['Total interest, with extra', money(r.withExtra.interest)]
      ]);
      if (r.target) {
        html += '<h3 class="dfs-calc-sub">Extra needed for your target</h3>';
        if (r.target.ok) {
          html += rows([
            ['Extra each month to finish in ' + v.targetYears + ' years', money2(r.target.extraPerMonth)],
            ['Interest that could be saved', money(r.target.interestSaved)]
          ]);
        } else html += '<p class="dfs-calc-note">' + esc(r.target.errors[0]) + '</p>';
      }
      return html;
    },
    summary: function (r, v) { return 'Extra repayments calculator: ' + money(v.amount) + ' at ' + pct(v.rate) + ', ' + v.years + ' years remaining, extra ' + money(v.extra) + ' a month and lump sum ' + money(v.lump) + '. Estimated interest saved ' + money(r.interestSaved) + ', time saved ' + monthsText(r.periodsSaved) + '.'; },
    loanType: function () { return 'Home loan'; },
    loanAmount: function (v) { return v.amount; }
  };

  CALCS.offset = {
    name: 'Offset account calculator',
    fields: [
      fld(F.amount, { label: 'Loan balance' }), F.rate,
      fld(F.years, { label: 'Years remaining on the loan' }),
      { key: 'offset', label: 'Offset account balance', kind: 'money', def: 50000 },
      { key: 'offsetAdd', label: 'Added to the offset each month', kind: 'money', def: 0 }
    ],
    run: function (v) { return C.offsetBenefit(v); },
    render: function (r, v) {
      var html = hero('Estimated interest saved over the loan', money(r.interestSaved));
      html += rows([
        ['Interest saved in the first year', money(r.firstYearSaved)],
        ['Time taken off the loan', monthsText(r.periodsSaved)],
        ['New loan length', lengthText(r.withOffset.periods, 12)],
        ['Total interest, no offset', money(r.base.interest)],
        ['Total interest, with offset', money(r.withOffset.interest)]
      ]);
      if (r.offsetExceedsLoan) html += '<p class="dfs-calc-note">The offset balance is higher than the loan. Interest is only charged on a balance above zero, so the surplus has no extra effect.</p>';
      html += '<p class="dfs-calc-note">Assumes the offset balance stays in the account and the repayment stays at the original required amount.</p>';
      return html;
    },
    summary: function (r, v) { return 'Offset calculator: ' + money(v.amount) + ' at ' + pct(v.rate) + ', ' + v.years + ' years remaining, offset ' + money(v.offset) + '. Estimated interest saved ' + money(r.interestSaved) + ', time saved ' + monthsText(r.periodsSaved) + '.'; },
    loanType: function () { return 'Home loan with offset'; },
    loanAmount: function (v) { return v.amount; }
  };

  CALCS.refinance = {
    name: 'Refinance calculator',
    fields: [
      { key: 'balance', label: 'Current loan balance', kind: 'money', def: 600000 },
      { key: 'currentRate', label: 'Current rate (% a year)', kind: 'pct', def: 6.5 },
      { key: 'remainingYears', label: 'Years remaining', kind: 'num', def: 25 },
      { key: 'newRate', label: 'New rate (% a year)', kind: 'pct', def: 6 },
      { key: 'newYears', label: 'New loan term (years)', kind: 'num', def: 25, followsKey: 'remainingYears' },
      { key: 'costs', label: 'Switching costs (discharge, application, other)', kind: 'money', def: 1000 },
      { key: 'cashback', label: 'Cashback offered', kind: 'money', def: 0 }
    ],
    run: function (v) { return C.refinance(v); },
    render: function (r, v) {
      var saving = r.monthlySaving;
      var html = hero(saving >= 0 ? 'Estimated saving each month' : 'Estimated increase each month', money2(Math.abs(saving)));
      var be;
      if (r.breakEvenMonths === 0) be = 'Immediate, cashback covers the costs';
      else if (r.breakEvenMonths === null) be = 'No break-even at these figures';
      else be = NUM1.format(r.breakEvenMonths) + ' months (' + monthsText(Math.ceil(r.breakEvenMonths)) + ')';
      html += rows([
        ['Current repayment', money2(r.currentPayment) + ' a month'],
        ['New repayment', money2(r.newPayment) + ' a month'],
        ['Net upfront cost after cashback', money(r.upfrontNet)],
        ['Time to recover the costs', be],
        ['Total saving over the new term, after costs', money(r.totalSaving)],
        ['Interest, current loan to the end', money(r.currentInterest)],
        ['Interest, new loan to the end', money(r.newInterest)]
      ]);
      if (r.longerTerm) html += '<p class="dfs-calc-note">The new term is longer than the time left on your current loan. A longer term can lower repayments while increasing the total interest paid. Compare like for like.</p>';
      if (r.cheaperOnlyByLongerTerm) html += '<p class="dfs-calc-note">At these figures the lower repayment comes from the longer term, not a cheaper loan. Total interest is higher.</p>';
      if (saving <= 0) html += '<p class="dfs-calc-note">At these figures the new loan may not reduce your repayments.</p>';
      return html;
    },
    summary: function (r, v) { return 'Refinance calculator: balance ' + money(v.balance) + ', current rate ' + pct(v.currentRate) + ', new rate ' + pct(v.newRate) + ', switching costs ' + money(v.costs) + '. Estimated monthly difference ' + money2(r.monthlySaving) + '.'; },
    loanType: function () { return 'Refinance'; },
    loanAmount: function (v) { return v.balance; }
  };

  CALCS.io = {
    name: 'Interest only vs principal and interest calculator',
    fields: [
      fld(F.amount, { def: 800000 }),
      { key: 'rate', label: 'Principal and interest rate (% a year)', kind: 'pct', def: 6 },
      { key: 'ioRate', label: 'Interest only rate (% a year)', kind: 'pct', def: 6.3 },
      fld(F.years, { label: 'Total loan term (years)' }),
      { key: 'ioYears', label: 'Interest only period (years)', kind: 'num', def: 5 }
    ],
    run: function (v) { return C.interestOnlyVsPI(v); },
    render: function (r, v) {
      var html = hero('Extra interest paid by going interest only first', money(r.extraInterest));
      html += '<table class="dfs-calc-table"><thead><tr><th></th><th>Principal and interest</th><th>Interest only first</th></tr></thead><tbody>' +
        '<tr><td>First ' + v.ioYears + ' years, per month</td><td>' + money2(r.piPayment) + '</td><td>' + money2(r.ioPayment) + '</td></tr>' +
        '<tr><td>Then, per month</td><td>' + money2(r.piPayment) + '</td><td>' + money2(r.afterPayment) + '</td></tr>' +
        '<tr><td>Total interest</td><td>' + money(r.piTotalInterest) + '</td><td>' + money(r.ioTotalInterest) + '</td></tr>' +
        '<tr><td>Balance after ' + v.ioYears + ' years</td><td>Lower, principal is being repaid</td><td>' + money(r.balanceAtReversion) + '</td></tr>' +
        '</tbody></table>';
      html += rows([
        ['Repayment jump when interest only ends', money2(r.paymentJump) + ' a month'],
        ['Repayment saved each month during interest only', money2(r.ioMonthlyDifference)]
      ]);
      html += '<p class="dfs-calc-note">When the interest only period ends, the full balance is repaid over the remaining ' + r.afterYears + ' years. Interest only rates are often different to principal and interest rates, so enter both from your own quote.</p>';
      return html;
    },
    summary: function (r, v) { return 'Interest only vs P&I: ' + money(v.amount) + ', ' + v.years + ' year term, ' + v.ioYears + ' years interest only. Estimated extra interest ' + money(r.extraInterest) + '.'; },
    loanType: function () { return 'Investment or interest only loan'; },
    loanAmount: function (v) { return v.amount; }
  };

  CALCS.deposit = {
    name: 'Deposit savings goal calculator',
    fields: [
      { key: 'mode', label: 'What do you want to work out?', kind: 'select', def: 'time', options: [['time', 'How long to reach my deposit'], ['monthly', 'How much to save each month']] },
      { key: 'price', label: 'Property price', kind: 'money', def: 800000 },
      { key: 'depositPct', label: 'Deposit (% of price)', kind: 'pct', def: 20 },
      { key: 'saved', label: 'Saved so far', kind: 'money', def: 30000 },
      { key: 'monthly', label: 'You can save each month', kind: 'money', def: 2500, showWhen: { mode: 'time' } },
      { key: 'months', label: 'Months until you want to buy', kind: 'num', def: 48, showWhen: { mode: 'monthly' } },
      { key: 'rate', label: 'Savings interest rate (% a year)', kind: 'pct', def: 4 }
    ],
    run: function (v) { return C.depositGoal(v); },
    render: function (r, v) {
      var html;
      if (v.mode === 'time') {
        if (r.reached === false) return '<p class="dfs-calc-note">At these figures the deposit target is not reached. Try a higher monthly amount.</p>';
        if (r.months === 0) return hero('Deposit target', 'Already reached') + rows([['Deposit needed', money(r.goal)]]);
        var d = new Date(); d.setMonth(d.getMonth() + r.months);
        html = hero('Estimated time to reach your deposit', lengthText(r.months, 12));
        html += rows([
          ['Deposit needed', money(r.goal)],
          ['Around', d.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })],
          ['Total you add', money(r.totalContributed)],
          ['Interest earned', money(r.interestEarned)],
          ['Loan amount needed', money(r.loanNeeded)]
        ]);
      } else {
        if (r.monthlyNeeded === 0) return hero('Deposit target', 'Already reached') + rows([['Deposit needed', money(r.goal)]]);
        html = hero('Estimated amount to save each month', money2(r.monthlyNeeded));
        html += rows([
          ['Deposit needed', money(r.goal)],
          ['Total you add', money(r.totalContributed)],
          ['Interest earned', money(r.interestEarned)],
          ['Loan amount needed', money(r.loanNeeded)]
        ]);
      }
      html += '<p class="dfs-calc-note">Deposit only. This does not include stamp duty, legal costs, lender fees or other costs of buying. Interest earned is shown before tax.</p>';
      return html;
    },
    summary: function (r, v) { return 'Deposit goal: property ' + money(v.price) + ', deposit ' + pct(v.depositPct) + ' (' + money(r.goal) + '), saved ' + money(v.saved) + '.'; },
    loanType: function () { return 'First home buyer or purchase'; },
    loanAmount: function (v) { return v.price * (1 - v.depositPct / 100); }
  };

  /* ---------- rendering pieces ---------- */
  function hero(label, value) {
    return '<div class="dfs-calc-hero"><div class="dfs-calc-hero-label">' + esc(label) + '</div><div class="dfs-calc-hero-value">' + esc(value) + '</div></div>';
  }
  function rows(list) {
    var h = '<dl class="dfs-calc-rows">';
    list.forEach(function (x) { if (x) h += '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>'; });
    return h + '</dl>';
  }

  /* ---------- mount ---------- */
  var uid = 0;
  function mount(el) {
    var id = el.getAttribute('data-calc');
    var def = CALCS[id];
    if (!def) return;
    var preset = {};
    try { preset = JSON.parse(el.getAttribute('data-preset') || '{}'); } catch (e) { preset = {}; }
    var n = ++uid;
    var touched = {};

    var inputsHtml = def.fields.map(function (f) {
      var val = preset[f.key] !== undefined ? preset[f.key] : f.def;
      var fid = 'dc' + n + '-' + f.key;
      var wrap = '<div class="dfs-calc-field" data-field="' + f.key + '">';
      wrap += '<label for="' + fid + '">' + esc(f.label) + '</label>';
      if (f.kind === 'select') {
        wrap += '<select id="' + fid + '" data-key="' + f.key + '">' + f.options.map(function (o) {
          return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('') + '</select>';
      } else {
        var shown = f.kind === 'money' ? INT.format(val) : String(val);
        wrap += '<div class="dfs-calc-input">' + (f.kind === 'money' ? '<span class="dfs-calc-unit">$</span>' : '') +
          '<input id="' + fid + '" data-key="' + f.key + '" data-kind="' + f.kind + '" type="text" inputmode="decimal" autocomplete="off" value="' + esc(shown) + '">' +
          (f.kind === 'pct' ? '<span class="dfs-calc-unit dfs-calc-unit-end">%</span>' : '') + '</div>';
      }
      return wrap + '</div>';
    }).join('');

    el.innerHTML =
      '<div class="dfs-calc-grid">' +
      '<div class="dfs-calc-inputs"><h2 class="dfs-calc-title">Your figures</h2>' + inputsHtml +
      '<p class="dfs-calc-note">Example figures and rates are shown for illustration only. They are not an offer or a current rate. Replace them with your own.</p></div>' +
      '<div class="dfs-calc-results" aria-live="polite"><h2 class="dfs-calc-title">Your estimate</h2><div class="dfs-calc-out"></div>' +
      '<button type="button" class="dfs-calc-cta">Talk to a broker about these figures</button>' +
      '<p class="dfs-calc-disclaimer">' + esc(DISCLAIMER) + '</p></div></div>';

    var out = el.querySelector('.dfs-calc-out');
    var cta = el.querySelector('.dfs-calc-cta');
    var last = null;

    function read() {
      var v = {};
      def.fields.forEach(function (f) {
        var inp = el.querySelector('[data-key="' + f.key + '"]');
        v[f.key] = f.kind === 'select' ? inp.value : parseNum(inp.value);
      });
      return v;
    }

    function visibility(v) {
      def.fields.forEach(function (f) {
        if (!f.showWhen) return;
        var show = Object.keys(f.showWhen).every(function (k) { return v[k] === f.showWhen[k]; });
        el.querySelector('[data-field="' + f.key + '"]').style.display = show ? '' : 'none';
      });
    }

    function calc() {
      var v = read();
      // The refinance new term mirrors the remaining term until the visitor edits it.
      def.fields.forEach(function (f) {
        if (f.followsKey && !touched[f.key]) {
          var src = el.querySelector('[data-key="' + f.followsKey + '"]').value;
          el.querySelector('[data-key="' + f.key + '"]').value = src;
          v[f.key] = parseNum(src);
        }
      });
      visibility(v);
      // Optional blank fields are passed through as NaN and dropped.
      var run = {};
      def.fields.forEach(function (f) {
        if (f.showWhen && !Object.keys(f.showWhen).every(function (k) { return v[k] === f.showWhen[k]; })) return;
        run[f.key] = v[f.key];
      });
      var r = def.run(run);
      if (!r.ok) {
        last = null;
        out.innerHTML = '<div class="dfs-calc-error" role="alert">' + r.errors.map(function (e) { return '<p>' + esc(e) + '</p>'; }).join('') + '</div>';
        cta.style.display = 'none';
        return;
      }
      last = { r: r, v: run };
      out.innerHTML = def.render(r, run);
      cta.style.display = '';
    }

    el.addEventListener('input', function (e) {
      var t = e.target;
      var key = t && t.getAttribute ? t.getAttribute('data-key') : null;
      // A follower field (new term) stops mirroring its source once the visitor edits it directly.
      if (key && def.fields.some(function (f) { return f.key === key && f.followsKey; })) touched[key] = true;
      calc();
    });
    el.addEventListener('change', calc);
    el.addEventListener('focusout', function (e) {
      var t = e.target;
      if (t && t.getAttribute && t.getAttribute('data-kind') === 'money') {
        var n2 = parseNum(t.value);
        if (isFinite(n2) && n2 >= 0) t.value = INT.format(n2);
      }
    });

    cta.addEventListener('click', function () {
      if (!last) return;
      var form = document.querySelector('.form-section form');
      if (!form) return;
      var set = function (name, value) { var i = form.querySelector('[name="' + name + '"]'); if (i) i.value = value; };
      set('loan_type', def.loanType(last.v));
      set('loan_amount', money(def.loanAmount(last.v)));
      set('notes', def.summary(last.r, last.v));
      var sec = document.querySelector('.form-section');
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth' });
    });

    calc();
  }

  function init() {
    var list = document.querySelectorAll('.dfs-calc[data-calc]');
    for (var i = 0; i < list.length; i++) mount(list[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.DFSCalcUI = { parseNum: parseNum, CALCS: CALCS };
})();
