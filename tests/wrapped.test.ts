import { describe, expect, it } from 'vitest';
import { createSeed } from '../src/data/seed';
import { buildWrapped, wrappedPrompt, wrappedYear } from '../src/lib/wrapped';
import type { State, Transaction } from '../src/types';
import { CAMPAIGN, CAMPAIGNS, handleAnnounce, sendNext, type AnnounceCtx } from '../netlify/lib/announce';
import { wrappedEmail, type Mail } from '../netlify/lib/emails';
import { sha256 } from '../netlify/functions/stats';
import { memStore } from './memstore';

// PULSE Wrapped: the year in story slides (worked out on the phone) and the email that says it's out.

let n = 0;
const tx = (date: string, merchant: string, amount: number, category: string, extra: Partial<Transaction> = {}): Transaction =>
  ({ id: `t${++n}`, date, merchant, amount, category, type: 'expense', account: 'acc', recurring: false, status: 'completed', ...extra }) as Transaction;

function year(today = '2026-12-26'): State {
  const s = createSeed();
  s.mode = 'personal';
  s.today = today;
  s.transactions = [];
  s.plans = [];
  s.splits = [];
  // Joined 1 March. Swiggy 3 times a month, Uber twice, a big October, a quiet June.
  for (let m = 3; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    for (const d of ['05', '12', '19']) s.transactions.push(tx(`2026-${mm}-${d}`, 'Swiggy', 400, 'food'));
    for (const d of ['08', '22']) s.transactions.push(tx(`2026-${mm}-${d}`, 'Uber', m === 6 ? 50 : 200, 'transport'));
    if (m === 10) s.transactions.push(tx('2026-10-25', 'Diwali shopping', 6000, 'shopping'));
    s.transactions.push(tx(`2026-${mm}-01`, 'Rent', 15000, 'rent', { recurring: true }));
  }
  s.transactions.unshift(tx('2026-03-01', 'Chai', 20, 'food'));
  return s;
}

describe('when Wrapped is out', () => {
  it('from 26 December to 31 January, for the year that just ended', () => {
    expect(wrappedYear('2026-12-25')).toBeNull();
    expect(wrappedYear('2026-12-26')).toBe(2026);
    expect(wrappedYear('2027-01-15')).toBe(2026);
    expect(wrappedYear('2027-02-01')).toBeNull();
  });
  it('Home offers it until it is watched', () => {
    const s = year();
    expect(wrappedPrompt(s)).toEqual({ year: 2026 });
    s.settings.wrappedSeen = '2026';
    expect(wrappedPrompt(s)).toBeNull();
  });
  it('not offered before 26 Dec, or when too little was logged', () => {
    expect(wrappedPrompt(year('2026-12-20'))).toBeNull();
    const s = year();
    s.transactions = s.transactions.slice(0, 5);
    expect(wrappedPrompt(s)).toBeNull();
  });
});

describe('the year, worked out', () => {
  const w = buildWrapped(year(), 2026);
  it('top spend is everyday spending only (rent not counted)', () => {
    expect(w.top[0].category).toBe('food');
    expect(w.top.map((t) => t.category)).not.toContain('rent');
    expect(w.top.reduce((a, t) => a + t.pct, 0)).toBeGreaterThanOrEqual(98);
  });
  it('ride or die: the most-used place, with counts', () => {
    expect(w.places[0]).toEqual({ name: 'Swiggy', count: 30 });
    expect(w.places[1]).toEqual({ name: 'Uber', count: 20 });
  });
  it('months before they joined are empty, October went off, June was calm', () => {
    expect(w.months[0]).toBeNull();
    expect(w.months[1]).toBeNull();
    expect(w.months[9]).toBe(1);
    expect(w.peak?.month).toBe('October');
    expect(w.peak!.pctAbove).toBeGreaterThan(100);
    expect(w.calm?.month).toBe('June');
  });
  it('no-spend days counted from the day they started, not 1 January', () => {
    expect(w.days).toBe(301); // 1 Mar to 26 Dec
    expect(w.noSpendDays).toBeLessThan(w.days);
    expect(w.noSpendDays).toBeGreaterThan(200);
  });
  it('gets a personality, and chips with no rupee amounts', () => {
    expect(w.persona.name).toBe('The Zen Monk');
    for (const c of w.chips) expect(c).not.toMatch(/₹|rs\.?\s?\d/i);
    expect(JSON.stringify(w)).not.toMatch(/₹/);
  });
  it('a big saver is The Quiet Saver', () => {
    const s = year();
    s.transactions.push(tx('2026-04-01', 'Salary', 100000, 'income', { type: 'income' }));
    s.transactions.push(tx('2026-04-02', 'To savings', 40000, 'transfer', { type: 'transfer', toAccount: 'pot:goa' }));
    const r = buildWrapped(s, 2026);
    expect(r.savedPct).toBeGreaterThanOrEqual(20);
    expect(r.persona.name).toBe('The Quiet Saver');
  });
});

describe('the Wrapped email', () => {
  const mail = wrappedEmail('Asha Mehta', 'https://pulsemoney.in/api/announce?u=u1&t=abc');
  it('says hi by first name and opens the Wrapped in the app', () => {
    expect(mail.html).toContain('Hey Asha');
    expect(mail.html).toContain('https://pulsemoney.in/?action=wrapped&amp;year=2026&amp;source=wrapped-email');
    expect(mail.text).toContain('https://pulsemoney.in/?action=wrapped&year=2026&source=wrapped-email');
    expect(mail.html).toContain('email/wrapped-2026.png');
  });
  it('plain subject (no emoji, no hype), unsubscribe link, no amounts', () => {
    expect(mail.subject).toBe('Your 2026 Wrapped is here');
    expect(mail.subject).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(mail.html).toContain('Unsubscribe');
    expect(mail.text).toContain('Unsubscribe: https://pulsemoney.in/api/announce?u=u1&t=abc');
    expect(mail.html).not.toMatch(/₹/);
  });
  it('is the current campaign, out from 26 December', () => {
    expect(CAMPAIGN).toBe('wrapped-2026');
    expect(CAMPAIGNS[CAMPAIGN].opens).toBe('2026-12-26');
  });
});

describe('sending the Wrapped email', () => {
  async function setup(now: string) {
    const store = memStore();
    [['Asha', 'asha@example.com'], ['Ravi', 'ravi@example.com']].forEach(([name, email], i) => {
      store.m.set(`n/${i + 1}`, { uid: `u${i + 1}` });
      store.m.set(`acct/u${i + 1}`, { uid: `u${i + 1}`, n: i + 1, email, name, created: '2026-10-01T00:00:00Z', sess: [] });
    });
    store.m.set('meta/count', { n: 2 });
    const sent: { to: string; mail: Mail }[] = [];
    const ctx: AnnounceCtx = {
      store: store as unknown as AnnounceCtx['store'],
      send: async (mails) => {
        sent.push(...mails);
        return true;
      },
      owner: 'owner@example.com',
      keyHash: await sha256('k'),
      now: new Date(now),
    };
    const post = (body: unknown) => handleAnnounce(new Request('https://pulsemoney.in/api/announce', { method: 'POST', headers: { 'content-type': 'application/json', 'x-stats-key': 'k' }, body: JSON.stringify(body) }), ctx);
    return { ctx, sent, post, store };
  }
  it('test copy any time; nobody else before 26 December', async () => {
    const { post, sent, ctx } = await setup('2026-12-20T06:00:00Z');
    expect((await post({ action: 'test' })).status).toBe(200);
    expect(sent.map((x) => x.to)).toEqual(['owner@example.com']);
    expect(sent[0].mail.subject).toBe('Your 2026 Wrapped is here');
    const r = await sendNext(ctx);
    expect(r.status).toBe(409);
    expect(String(r.body.error)).toMatch(/2026-12-26/);
    expect(sent).toHaveLength(1);
  });
  it('from 26 December the daily run sends to everyone once, with unsubscribe headers', async () => {
    const { post, sent, ctx } = await setup('2026-12-20T06:00:00Z');
    await post({ action: 'test' });
    ctx.now = new Date('2026-12-26T05:43:00Z');
    const r = await sendNext(ctx);
    expect(r.status).toBe(200);
    expect(sent.slice(1).map((x) => x.to).sort()).toEqual(['asha@example.com', 'ravi@example.com']);
    expect(sent[1].mail.headers?.['List-Unsubscribe']).toMatch(/^<https:\/\/pulsemoney\.in\/api\/announce\?u=/);
    // Running again sends nothing new.
    const again = await sendNext(ctx);
    expect(again.body.sent).toBe(0);
    expect(sent).toHaveLength(3);
  });
  it('needs the test copy first, even on the day', async () => {
    const { ctx, sent } = await setup('2026-12-26T05:43:00Z');
    const r = await sendNext(ctx);
    expect(r.status).toBe(409);
    expect(sent).toHaveLength(0);
  });
});
