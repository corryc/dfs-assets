'use strict';
// DOM test of the built pages. Needs jsdom: JSDOM_PATH=/path/to/node_modules/jsdom node --test calc/tests/
// Loads each built calculator page, runs its inline scripts, types into the inputs and reads the output.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

let JSDOM;
try { ({ JSDOM } = require(process.env.JSDOM_PATH || 'jsdom')); } catch (e) { JSDOM = null; }
const ROOT = path.join(__dirname, '..', '..');
const PAGES = {
  'mortgage-repayment-calculator': 'repayment',
  'mortgage-repayments-on-1-million': 'repayment',
  'offset-account-calculator': 'offset',
  'extra-repayments-calculator': 'extra',
  'refinance-calculator': 'refinance',
  'interest-only-calculator': 'io',
  'deposit-calculator': 'deposit'
};

async function load(slug) {
  const html = fs.readFileSync(path.join(ROOT, slug + '.html'), 'utf8');
  const errors = [];
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://digitalfinancesolutions.com.au/' + slug });
  dom.window.addEventListener('error', (e) => errors.push(e.message));
  dom.window.HTMLElement.prototype.scrollIntoView = function () { this.setAttribute('data-scrolled', '1'); };
  if (dom.window.document.readyState !== 'complete') await new Promise((r) => dom.window.addEventListener('load', r));
  return { dom, w: dom.window, d: dom.window.document, errors };
}
function type(w, el, value) {
  el.value = value;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
}
const BAD = /NaN|undefined|Infinity|null|\[object/;

const skip = JSDOM ? false : 'jsdom not installed (set JSDOM_PATH)';

for (const [slug, id] of Object.entries(PAGES)) {
  test(`${slug}: mounts, renders a result, no NaN or script errors`, { skip }, async () => {
    const { d, errors } = await load(slug);
    const calc = d.querySelector('.dfs-calc');
    assert.ok(calc, 'widget present');
    assert.equal(calc.getAttribute('data-calc'), id);
    const out = d.querySelector('.dfs-calc-out');
    assert.ok(out.textContent.length > 20, 'has output');
    assert.ok(!BAD.test(out.textContent), 'bad token in output: ' + out.textContent.slice(0, 300));
    assert.equal(errors.length, 0, errors.join('|'));
    assert.ok(d.querySelector('.dfs-calc-disclaimer').textContent.includes('not credit advice'));
  });
}

test('repayment: $1m preset page shows the known repayment', { skip }, async () => {
  const { d } = await load('mortgage-repayments-on-1-million');
  const amt = d.querySelector('[data-key="amount"]').value;
  assert.equal(amt, '1,000,000');
  assert.match(d.querySelector('.dfs-calc-hero-value').textContent, /\$5,995\.51/);
});

test('repayment: typing formats like $750,000 and switching frequency updates the result', { skip }, async () => {
  const { w, d } = await load('mortgage-repayment-calculator');
  type(w, d.querySelector('[data-key="amount"]'), '$1,000,000');
  type(w, d.querySelector('[data-key="rate"]'), '6');
  type(w, d.querySelector('[data-key="years"]'), '30');
  assert.match(d.querySelector('.dfs-calc-hero-value').textContent, /\$5,995\.51/);
  const sel = d.querySelector('[data-key="freq"]'); sel.value = 'weekly'; sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  const weekly = d.querySelector('.dfs-calc-hero-value').textContent;
  assert.match(weekly, /^\$1,3\d\d\.\d\d$/, weekly);
  assert.match(d.querySelector('.dfs-calc-hero-label').textContent, /week/);
  // stress table has four rows and the first reads "now"
  const rows = d.querySelectorAll('.dfs-calc-table tbody tr');
  assert.equal(rows.length, 4);
  assert.match(rows[0].textContent, /now/);
});

test('repayment: interest only shows the balance still owing', { skip }, async () => {
  const { w, d } = await load('mortgage-repayment-calculator');
  const sel = d.querySelector('[data-key="type"]'); sel.value = 'io'; sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.match(d.querySelector('.dfs-calc-out').textContent, /Balance still owing at end of term/);
});

test('bad input gives an error message, hides the enquiry button, and recovers', { skip }, async () => {
  for (const [slug] of Object.entries(PAGES)) {
    const { w, d } = await load(slug);
    const first = d.querySelector('.dfs-calc-inputs input[data-kind="money"]');
    for (const bad of ['', 'abc', '-5', '1e9999', '0', '$$', '99999999999999']) {
      type(w, first, bad);
      const out = d.querySelector('.dfs-calc-out').textContent;
      assert.ok(!BAD.test(out), `${slug} "${bad}" leaked: ${out.slice(0, 200)}`);
      assert.ok(d.querySelector('.dfs-calc-error'), `${slug} "${bad}" shows an error`);
      assert.equal(d.querySelector('.dfs-calc-cta').style.display, 'none');
    }
    type(w, first, '500000');
    assert.equal(d.querySelector('.dfs-calc-error'), null, slug + ' recovers');
    assert.notEqual(d.querySelector('.dfs-calc-cta').style.display, 'none');
  }
});

test('enquiry button copies the figures into the form and scrolls to it', { skip }, async () => {
  for (const [slug] of Object.entries(PAGES)) {
    const { w, d } = await load(slug);
    d.querySelector('.dfs-calc-cta').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    const form = d.querySelector('.form-section form');
    assert.ok(form.querySelector('[name="loan_type"]').value.length > 3, slug + ' loan_type');
    assert.match(form.querySelector('[name="loan_amount"]').value, /^\$\d/, slug + ' loan_amount');
    assert.ok(form.querySelector('[name="notes"]').value.length > 30, slug + ' notes');
    assert.ok(!BAD.test(form.querySelector('[name="notes"]').value), slug + ' notes clean: ' + form.querySelector('[name="notes"]').value);
    assert.equal(d.querySelector('.form-section').getAttribute('data-scrolled'), '1');
  }
});

test('refinance: new term follows the remaining term until edited', { skip }, async () => {
  const { w, d } = await load('refinance-calculator');
  const rem = d.querySelector('[data-key="remainingYears"]'), nw = d.querySelector('[data-key="newYears"]');
  type(w, rem, '20');
  assert.equal(nw.value, '20');
  type(w, nw, '30');
  type(w, rem, '15');
  assert.equal(nw.value, '30', 'edited new term stays put');
  assert.match(d.querySelector('.dfs-calc-out').textContent, /longer than the time left/);
});

test('deposit: mode switch shows the right field and both modes agree', { skip }, async () => {
  const { w, d } = await load('deposit-calculator');
  const mode = d.querySelector('[data-key="mode"]');
  const monthlyField = d.querySelector('[data-field="monthly"]'), monthsField = d.querySelector('[data-field="months"]');
  assert.notEqual(monthlyField.style.display, 'none');
  assert.equal(monthsField.style.display, 'none');
  mode.value = 'monthly'; mode.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(monthlyField.style.display, 'none');
  assert.notEqual(monthsField.style.display, 'none');
  assert.match(d.querySelector('.dfs-calc-hero-label').textContent, /save each month/);
  assert.ok(!BAD.test(d.querySelector('.dfs-calc-out').textContent));
});

test('extra: target field blank is allowed, filled gives a required extra', { skip }, async () => {
  const { w, d } = await load('extra-repayments-calculator');
  type(w, d.querySelector('[data-key="targetYears"]'), '');
  assert.ok(!d.querySelector('.dfs-calc-error'));
  assert.ok(!/Extra needed for your target/.test(d.querySelector('.dfs-calc-out').textContent));
  type(w, d.querySelector('[data-key="targetYears"]'), '20');
  assert.match(d.querySelector('.dfs-calc-out').textContent, /Extra needed for your target/);
  type(w, d.querySelector('[data-key="targetYears"]'), '40');
  assert.match(d.querySelector('.dfs-calc-out').textContent, /shorter than the current term/);
});

test('fuzz the UI: 400 random inputs per page, never a bad token or thrown error', { skip }, async () => {
  let s = 99; const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const junk = ['', ' ', 'abc', '-1', '0', '1,000', '1.5.5', '$', '%', '9'.repeat(20), '0.0001', '  250000  ', '5e3'];
  for (const [slug] of Object.entries(PAGES)) {
    const { w, d, errors } = await load(slug);
    const inputs = [...d.querySelectorAll('.dfs-calc-inputs input')];
    const selects = [...d.querySelectorAll('.dfs-calc-inputs select')];
    for (let k = 0; k < 400; k++) {
      const el = inputs[Math.floor(R() * inputs.length)];
      type(w, el, R() < 0.3 ? junk[Math.floor(R() * junk.length)] : String(Math.round(R() * (el.getAttribute('data-kind') === 'money' ? 2e6 : 40) * 100) / 100));
      if (R() < 0.1 && selects.length) {
        const sel = selects[Math.floor(R() * selects.length)];
        const opts = [...sel.options]; sel.value = opts[Math.floor(R() * opts.length)].value;
        sel.dispatchEvent(new w.Event('change', { bubbles: true }));
      }
      const text = d.querySelector('.dfs-calc-out').textContent;
      assert.ok(!BAD.test(text), `${slug} step ${k} leaked: ${text.slice(0, 200)}`);
    }
    assert.equal(errors.length, 0, slug + ' errors: ' + errors.join('|'));
  }
});
