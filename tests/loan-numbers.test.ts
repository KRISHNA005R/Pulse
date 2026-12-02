import { describe, expect, it } from 'vitest';
import { createSeed } from '../src/data/seed';
import { processDueDebts, stepLoanDate } from '../src/store/store';
import { applyMoney, debtDue, debtFreeDate, loanSchedule, prepaySavings } from '../src/lib/finance';
import type { Debt, State } from '../src/types';

// Loan numbers people plan their months around: when it ends, how many EMIs are left, and what
// paying extra really saves. Cases from real loans: an iPhone on 0% EMI and a ₹60,000 personal loan.

function withLoan(today: string, d: Partial<Debt>): { s: State; d: Debt } {
  const s = createSeed();
  s.mode = 'personal';
  s.today = today;
  const loan = { ...s.debts[0], autoDebit: true, ...d } as Debt;
  s.debts = [loan];
  return { s, d: loan };
}

describe('EMIs left, worked out like the app records them', () => {
  it('₹6,814 at 0% with ₹3,413 EMIs: 2 EMIs, the last one ₹3,401, no interest', () => {
    expect(loanSchedule(6814, 0, 3413)).toEqual({ emis: 2, interest: 0, last: 3401 });
  });
  it('₹60,000 at 0% with ₹30,000 EMIs: exactly 2', () => {
    expect(loanSchedule(60000, 0, 30000)).toEqual({ emis: 2, interest: 0, last: 30000 });
  });
  it('a 12% loan: the interest is what is really paid, not EMIs × count − loan', () => {
    // ₹1,00,000, ₹10,000 EMI: 11 EMIs, ₹5,898 interest (the old sum said ₹10,000).
    const r = loanSchedule(100000, 12, 10000)!;
    expect(r.emis).toBe(11);
    expect(r.interest).toBe(5898);
  });
  it('an EMI below the interest never ends', () => {
    expect(loanSchedule(100000, 24, 1000)).toBeNull();
  });
});

describe('debt-free date counts from the next EMI date', () => {
  it('EMIs on 12 Dec and 12 Jan: debt-free in January (today is 2 Dec)', () => {
    const { s, d } = withLoan('2026-12-02', { remaining: 60000, minPayment: 30000, rate: 0, dueDay: 12, nextDate: '2026-12-12' });
    expect(debtFreeDate(s, d)).toBe('2027-01-12');
  });
  it('EMIs on 2 Jan and 2 Feb: debt-free in February', () => {
    const { s, d } = withLoan('2026-12-02', { remaining: 6814, minPayment: 3413, rate: 0, dueDay: 2, nextDate: '2027-01-02' });
    expect(debtFreeDate(s, d)).toBe('2027-02-02');
  });
  it('first EMI a few months away: the date follows it, not today', () => {
    const { s, d } = withLoan('2026-12-02', { remaining: 20000, minPayment: 10000, rate: 0, dueDay: 5, nextDate: '2027-03-05' });
    expect(debtFreeDate(s, d)).toBe('2027-04-05');
  });
  it('paying extra each month brings it closer', () => {
    const { s, d } = withLoan('2026-12-02', { remaining: 60000, minPayment: 30000, rate: 0, dueDay: 12, nextDate: '2026-12-12' });
    expect(debtFreeDate(s, d, 30000)).toBe('2026-12-12');
  });
});

describe('what paying extra saves', () => {
  it('never shows negative interest on a 0% loan', () => {
    const d = { remaining: 6814, minPayment: 3413, rate: 0 } as Debt;
    for (const extra of [500, 1000, 3500, 5000]) {
      const r = prepaySavings(d, extra);
      expect(r.interest).toBe(0);
      expect(r.months).toBeGreaterThanOrEqual(0);
    }
    expect(prepaySavings(d, 3500).months).toBe(1); // ₹3,314 left: one EMI
  });
  it('on a loan with interest, saves real interest', () => {
    const d = { remaining: 100000, minPayment: 10000, rate: 12 } as Debt;
    const r = prepaySavings(d, 20000);
    expect(r.months).toBe(2);
    expect(r.interest).toBeGreaterThan(0);
    expect(r.interest).toBeLessThan(5898);
  });
});

describe('deleting an EMI keeps the loan true', () => {
  it('the deleted EMI is due again, and Undo puts everything back', () => {
    // 2 Dec EMI recorded automatically: ₹10,227 → ₹6,814, next EMI 2 Jan.
    const { s, d } = withLoan('2026-12-02', { remaining: 10227, minPayment: 3413, rate: 0, dueDay: 2, nextDate: '2026-12-02' });
    const [tx] = processDueDebts(s);
    expect(d.remaining).toBe(6814);
    expect(debtDue(s, d)).toBe('2027-01-02');
    expect(debtFreeDate(s, d)).toBe('2027-02-02');

    // Swiped away (what the store's deleteTransaction does).
    applyMoney(s, tx, -1);
    stepLoanDate(s, tx, -1);
    s.transactions = s.transactions.filter((t) => t.id !== tx.id);
    expect(d.remaining).toBe(10227);
    expect(debtDue(s, d)).toBe('2026-12-02'); // not 2 Jan with one EMI missing
    expect(debtFreeDate(s, d)).toBe('2027-02-02'); // still February, not March

    // Undo.
    s.transactions.unshift(tx);
    applyMoney(s, tx, 1);
    stepLoanDate(s, tx, 1);
    expect(d.remaining).toBe(6814);
    expect(debtDue(s, d)).toBe('2027-01-02');
  });
  it('deleting an older EMI leaves the next date alone', () => {
    const { s, d } = withLoan('2026-12-02', { remaining: 13640, minPayment: 3413, rate: 0, dueDay: 2, nextDate: '2026-11-02' });
    s.today = '2026-11-02';
    const [nov] = processDueDebts(s);
    s.today = '2026-12-02';
    processDueDebts(s);
    expect(debtDue(s, d)).toBe('2027-01-02');
    stepLoanDate(s, nov, -1);
    expect(debtDue(s, d)).toBe('2027-01-02');
  });
});
