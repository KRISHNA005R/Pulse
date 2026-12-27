import { describe, expect, it } from 'vitest';
import { createSeed } from '../src/data/seed';
import { applyMoney, moneyEffects } from '../src/lib/finance';
import { merge3 } from '../src/lib/sync';
import type { State, Transaction } from '../src/types';

// Balances after syncing between devices. A balance must always be exactly where the account
// started plus what its entries did, however the devices met: these are the ways it went wrong
// before (spending counted twice, or one phone's spending lost).

let n = 0;
function fresh(): State {
  const s = createSeed();
  s.mode = 'personal';
  s.transactions = [];
  s.accounts = [{ id: 'hdfc', name: 'HDFC Bank', institution: 'HDFC', type: 'savings', balance: 10000, spendable: true }] as State['accounts'];
  s.cards = [];
  s.plans = [];
  s.debts = [{ id: 'iph', name: 'Iphone 16', lender: 'Bajaj', kind: 'personal-loan', remaining: 6826, minPayment: 3413, dueDay: 2, rate: 0, autoDebit: true, nextDate: '2027-01-02' }] as State['debts'];
  return s;
}
const clone = (s: State) => structuredClone(s);
function spend(s: State, amount: number, extra: Partial<Transaction> = {}): Transaction {
  const tx = { id: `t${++n}`, date: '2026-12-20', merchant: 'Spend', amount, category: 'food', type: 'expense', account: 'hdfc', recurring: false, status: 'completed', ...extra } as Transaction;
  s.transactions.unshift(tx);
  applyMoney(s, tx, 1);
  return tx;
}
function remove(s: State, id: string) {
  const i = s.transactions.findIndex((t) => t.id === id);
  applyMoney(s, s.transactions[i], -1);
  s.transactions.splice(i, 1);
}
const bal = (s: State) => s.accounts.find((a) => a.id === 'hdfc')!.balance;
/** The truth: where it started plus what the entries do. */
const truth = (s: State, start = 10000) => start + (moneyEffects(s).get('accounts:hdfc') ?? 0);

describe('balances after a sync', () => {
  it('both phones spend: both spends come off, once each', () => {
    const base = fresh();
    const a = clone(base);
    const b = clone(base);
    spend(a, 500);
    spend(b, 300);
    const m = merge3(base, a, b);
    expect(bal(m)).toBe(9200);
    expect(m.transactions).toHaveLength(2);
  });

  it('a sync cut off halfway (an old "last synced" copy) does not count spending twice', () => {
    const base = fresh();
    const phone = clone(base);
    spend(phone, 2000); // pushed, but the phone closed before it remembered that
    const server = clone(phone);
    spend(server, 700); // the laptop added this since
    // Next time the phone merges against its old copy: before, this took ₹2,000 off twice (₹5,300).
    const m = merge3(base, phone, server);
    expect(bal(m)).toBe(7300);
    expect(m.transactions).toHaveLength(2);
  });

  it('signing in on a phone that already has entries keeps both phones’ spending', () => {
    const start = fresh();
    const phone = clone(start);
    const laptop = clone(start);
    spend(phone, 1200);
    spend(laptop, 800);
    // No shared copy yet (null): before, one side's balance simply won and ₹800 or ₹1,200 went missing.
    for (const preferLocal of [true, false]) {
      const m = merge3(null, phone, laptop, preferLocal);
      expect(bal(m)).toBe(8000);
      expect(m.transactions).toHaveLength(2);
    }
  });

  it('the same automatic EMI recorded on both phones comes off the bank and the loan once', () => {
    const base = fresh();
    const a = clone(base);
    const b = clone(base);
    const emi = { id: 'emi-iph-2027-01-02', amount: 3413, debtId: 'iph', principal: 3413, category: 'bills', recurring: true, notes: 'Auto-debit' };
    spend(a, 3413, emi);
    spend(b, 3413, emi);
    const m = merge3(base, a, b);
    expect(bal(m)).toBe(10000 - 3413);
    expect(m.debts[0].remaining).toBe(3413);
  });

  it('deleted on one phone, edited on the other: the balance matches whatever entry is kept', () => {
    const base = fresh();
    const t = spend(base, 400);
    const a = clone(base);
    const b = clone(base);
    remove(a, t.id);
    const e = b.transactions[0];
    applyMoney(b, e, -1);
    e.amount = 450;
    applyMoney(b, e, 1);
    const m = merge3(base, a, b);
    expect(bal(m)).toBe(truth(m));
  });

  it('a balance typed in on one phone, a spend on the other: both count', () => {
    const base = fresh();
    const a = clone(base);
    const b = clone(base);
    a.accounts[0].balance = 25000; // "my real balance is ₹25,000"
    spend(b, 1000);
    const m = merge3(base, a, b);
    expect(bal(m)).toBe(24000);
  });

  it('plans and loans follow their entries too', () => {
    const base = fresh();
    base.plans = [{ id: 'goa', name: 'Goa', icon: '🏖️', kind: 'goal', target: 20000, saved: 0, startDate: '2026-12-01', targetDate: '2027-03-01', status: 'active', categories: [], cycleReserve: 0, contributions: [] }] as unknown as State['plans'];
    const a = clone(base);
    const b = clone(base);
    spend(a, 1500, { type: 'transfer', toAccount: 'pot:goa', category: 'transfer' });
    const server = clone(a);
    spend(server, 500, { type: 'transfer', toAccount: 'pot:goa', category: 'transfer' });
    // a merges against the old copy after a cut-off sync.
    const m = merge3(base, a, server);
    expect(m.plans[0].saved).toBe(2000);
    expect(bal(m)).toBe(8000);
    void b;
  });
});

describe('many syncs, some cut off halfway', () => {
  it('balances always equal start + entries, and no entry is lost or doubled', () => {
    // Two phones and the server, random spends, deletes and syncs; a sync is cut off a third of the
    // time (the phone keeps its old copy as "last synced").
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let run = 0; run < 40; run++) {
      let server = fresh();
      const phones = [{ s: clone(server), base: clone(server) }, { s: clone(server), base: clone(server) }];
      const alive = new Set<string>();
      for (let step = 0; step < 30; step++) {
        const p = phones[Math.floor(rand() * 2)];
        const r = rand();
        if (r < 0.45) alive.add(spend(p.s, Math.round(rand() * 900) + 10).id);
        else if (r < 0.55 && p.s.transactions.length) {
          const t = p.s.transactions[Math.floor(rand() * p.s.transactions.length)];
          remove(p.s, t.id);
          alive.delete(t.id);
        } else {
          // Sync: merge with the server, the server takes the result.
          const merged = merge3(p.base, p.s, server, true);
          server = clone(merged);
          p.s = clone(merged);
          if (rand() > 0.33) p.base = clone(merged); // a cut-off sync keeps the old copy
        }
        for (const x of [server, ...phones.map((q) => q.s)]) {
          expect(bal(x)).toBeCloseTo(truth(x), 2);
          expect(new Set(x.transactions.map((t) => t.id)).size).toBe(x.transactions.length);
        }
      }
    }
  });
});

describe('fixing balances from an earlier copy', () => {
  it('goes back to the balance then, plus everything logged since, and nothing else changes', async () => {
    const { balancesFromCopy } = await import('../src/lib/finance');
    const good = fresh();
    spend(good, 1000); // right then: ₹9,000
    const now = clone(good);
    spend(now, 250);
    spend(now, 750);
    now.accounts[0].balance = -8015; // gone wrong since
    const rows = balancesFromCopy(now, good);
    expect(rows).toEqual([{ kind: 'accounts', id: 'hdfc', name: 'HDFC Bank', then: 9000, now: -8015, next: 8000 }]);
  });
});
