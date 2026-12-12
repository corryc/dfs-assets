// Dumps random cases and engine results for the Python cross-check.
const C = require('../engine.js');
let s = 777; const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const b = (a, z) => a + (z - a) * R();
const out = [];
for (let k = 0; k < 300; k++) {
  const amount = Math.round(b(50000, 3e6)), rate = Math.round(b(0.5, 12) * 100) / 100, years = Math.round(b(3, 35));
  const freq = ['monthly', 'fortnightly', 'weekly'][Math.floor(R() * 3)];
  const extra = Math.round(b(0, 2000)), lump = Math.round(b(0, amount * 0.3)), offset = Math.round(b(0, amount * 0.5));
  const rep = C.repayment({ amount, rate, years, freq, type: 'pi' });
  const ex = C.extraRepayments({ amount, rate, years, extra, lump });
  const of = C.offsetBenefit({ amount, rate, years, offset, offsetAdd: 0 });
  out.push({ amount, rate, years, freq, extra, lump, offset,
    payment: rep.payment, totalInterest: rep.totalInterest,
    xPeriods: ex.withExtra.periods, xInterest: ex.withExtra.interest,
    oPeriods: of.withOffset.periods, oInterest: of.withOffset.interest });
}
console.log(JSON.stringify(out));
