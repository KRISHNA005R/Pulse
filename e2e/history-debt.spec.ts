import { expect, test, type Page } from '@playwright/test';
import { openDemo, setState, state } from './helpers';

// Spending history and Debt, redesigned: charts first, very little text, the long lists folded away.

// A fixed day mid-month, so these don't depend on the real date (on the 1st, the new month has no
// spending yet and the last month may have no salary in it).
const MID_MONTH = new Date('2026-10-20T12:00:00+05:30');

async function openHistory(page: Page) {
  await page.clock.install({ time: MID_MONTH });
  await openDemo(page);
  await page.locator('nav').getByRole('button', { name: 'You' }).first().click();
  await page.getByRole('button', { name: /Spending history/ }).click();
  await expect(page.getByRole('heading', { name: 'Spending history' })).toBeVisible();
}
async function openDebt(page: Page, change?: string) {
  await openDemo(page);
  if (change) await setState(page, change);
  await page.locator('nav').getByRole('button', { name: 'You' }).first().click();
  await page.getByRole('button', { name: /^(Debt|Loans)/ }).first().click();
  await expect(page.getByTestId('debt-left').first()).toBeVisible();
}

// ---------- Spending history ----------
test('history: the picked bar carries its own amount, and tapping another bar moves it', async ({ page }) => {
  await openHistory(page);
  const label = page.getByTestId('bar-label');
  await expect(label).toHaveCount(1);
  await expect(label).toContainText('₹');
  const bars = page.getByRole('radio');
  const n = await bars.count();
  expect(n).toBeGreaterThan(1);
  await bars.nth(0).click();
  await expect(bars.nth(0)).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('sel-month')).toContainText('January');
});

test('history: the picked month splits into a coloured bar of its top categories', async ({ page }) => {
  await openHistory(page);
  const split = page.getByTestId('month-split');
  await expect(split).toBeVisible();
  expect(await split.locator('[data-cat]').count()).toBeGreaterThan(1);
});

test('history: where it went is a donut with the top five, the rest folded away', async ({ page }) => {
  await openHistory(page);
  const donut = page.getByTestId('cat-donut');
  await expect(donut).toBeVisible();
  expect(await donut.locator('circle[data-cat]').count()).toBeGreaterThan(1);
  const legend = page.getByTestId('cat-legend').locator('li');
  expect(await legend.count()).toBeLessThanOrEqual(5);
  const more = page.getByRole('button', { name: /All categories/ });
  if (await more.count()) {
    await more.click();
    expect(await legend.count()).toBeGreaterThan(5);
  }
});

test('history: month by month shows the last three, the rest behind "Show all"', async ({ page }) => {
  await openHistory(page);
  const rows = page.getByTestId('month-row');
  expect(await rows.count()).toBeLessThanOrEqual(3);
  const all = page.getByRole('button', { name: /Show all \d+ months/ });
  if (await all.count()) {
    await all.click();
    expect(await rows.count()).toBeGreaterThan(3);
  }
  await rows.first().click();
  await expect(page.getByRole('dialog').last()).toBeVisible(); // the recap
});

test('history: a shorter page with less text', async ({ page }) => {
  await openHistory(page);
  await expect(page.getByText('Tap a bar to see that month', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Export a backup from You', { exact: false })).toHaveCount(0);
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(h).toBeLessThan(1650);
});

// ---------- Debt ----------
test('debt: EMI, next date and rate as three chips', async ({ page }) => {
  await openDebt(page);
  const s = await state(page);
  const d = s.debts[0];
  await expect(page.getByTestId('chip-emi')).toContainText(`₹${d.minPayment.toLocaleString('en-IN')}`);
  await expect(page.getByTestId('chip-next')).toBeVisible();
  await expect(page.getByTestId('chip-rate')).toContainText(`${d.rate}%`);
});

test('debt: the next EMI split is one short line (off the loan, interest)', async ({ page }) => {
  await openDebt(page);
  const parts = page.getByTestId('emi-parts');
  await expect(parts).toContainText('off the loan');
  await expect(parts).toContainText('interest');
  await expect(page.getByText(/PULSE records/)).toHaveCount(0);
});

// Two real loans on 2 Dec: an iPhone on 0% EMI (₹3,413) and ₹60,000 lent by a friend (₹30,000 on the 12th).
const TWO_LOANS = `
  s.debts = [
    { id: 'iph', name: 'Iphone 16', lender: 'Bajaj', kind: 'personal-loan', remaining: 10227, minPayment: 3413, dueDay: 2, rate: 0, autoDebit: true, nextDate: '2026-12-02' },
    { id: 'pap', name: 'Pappu', lender: 'Personal', kind: 'personal-loan', remaining: 60000, minPayment: 30000, dueDay: 12, rate: 0, autoDebit: true, nextDate: '2026-12-12' },
  ];
`;
test('debt: ends on the last EMI date (12 Dec + 12 Jan = January), with EMIs left', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-02T12:00:00+05:30') });
  await openDebt(page, TWO_LOANS);
  const pappu = page.locator('article', { hasText: 'Pappu' });
  await expect(pappu.getByTestId('debt-free-date')).toHaveText('January 2027');
  await expect(pappu.getByTestId('emis-left')).toHaveText('2 EMIs left');
});

test('debt: paying extra on a 0% loan never shows negative interest', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-02T12:00:00+05:30') });
  await openDebt(page, TWO_LOANS);
  const pappu = page.locator('article', { hasText: 'Pappu' });
  await pappu.getByRole('button', { name: /What if I pay extra/ }).click();
  const result = pappu.getByTestId('what-if-result');
  // Opens on the smallest extra that ends it sooner: +₹30,000 → one EMI on 12 Dec.
  await expect(result).toHaveText('Debt-free by December 2026 · 1 EMI fewer');
  await pappu.getByRole('slider').fill('1000');
  await expect(result).toHaveText('Same end month. Slide a bit more.');
  await expect(page.getByText(/₹-|-₹|less interest/)).toHaveCount(0);
});

test('debt: swiping away an EMI asks first, and the loan stays right after deleting', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-02T12:00:00+05:30') });
  await openDemo(page);
  // The 2 Dec EMI was recorded: ₹6,814 left, next EMI 2 Jan, debt-free February.
  await setState(page, `${TWO_LOANS}
    const d = s.debts[0];
    d.remaining = 6814; d.nextDate = '2027-01-02';
    s.transactions.unshift({ id: 'emi-iph-2026-12-02', merchant: 'Iphone 16 EMI', amount: 3413, type: 'expense', category: 'bills', date: '2026-12-02', account: s.accounts[0].id, recurring: true, status: 'completed', debtId: 'iph', principal: 3413, notes: 'Auto-debit' });
    s.accounts[0].balance -= 3413;
  `);
  await page.locator('nav').getByRole('button', { name: 'Activity' }).first().click();
  const li = page.locator('li', { has: page.getByText('Iphone 16 EMI', { exact: true }) }).first();
  // Swipe it left and tap Delete.
  const b = (await li.getByRole('button').last().boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const y = b.y + b.height / 2;
  const x0 = b.x + b.width - 20;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= 14; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 - (150 * i) / 14, y }] });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(120);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await li.getByRole('button', { name: 'Delete' }).click();
  // Nothing deleted yet: it asks, and says what happens to the loan.
  expect((await state(page)).transactions.some((t: { id: string }) => t.id === 'emi-iph-2026-12-02')).toBe(true);
  await expect(page.getByTestId('delete-question')).toHaveText('Delete this EMI? ₹3,413 goes back on Iphone 16, and this EMI is due again.');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  const s = await state(page);
  const d = s.debts.find((x) => x.id === 'iph')!;
  expect(d.remaining).toBe(10227);
  expect(d.nextDate).toBe('2026-12-02'); // due again, not skipped to January
  // The loan still ends in February.
  await page.locator('nav').getByRole('button', { name: 'You' }).first().click();
  await page.getByRole('button', { name: /^(Debt|Loans)/ }).first().click();
  await expect(page.locator('article', { hasText: 'Iphone 16' }).getByTestId('debt-free-date')).toHaveText('February 2027');
});

test('debt: debt-free date up front; the extra-payment slider opens only when asked', async ({ page }) => {
  await openDebt(page);
  await expect(page.getByTestId('debt-free-date')).toContainText(/\d{4}/);
  await expect(page.getByRole('slider')).toHaveCount(0);
  await page.getByRole('button', { name: /What if I pay extra/ }).click();
  const slider = page.getByRole('slider');
  await expect(slider).toBeVisible();
  await expect(page.getByTestId('what-if-result')).toContainText(/Debt-free by \w+ \d{4} · \d+ EMIs? fewer/);
});

test('debt: a manual loan shows "Mark as paid" next to "Paid early / extra"', async ({ page }) => {
  await openDebt(page, 's.debts[0].autoDebit = false;');
  await expect(page.getByRole('button', { name: 'Mark as paid' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Paid early / extra' })).toBeVisible();
});

test('debt: no credit cards row (cards have their own section)', async ({ page }) => {
  await openDebt(page);
  await expect(page.getByRole('button', { name: /Credit cards/ })).toHaveCount(0);
});

test('history: this month\'s "left" is Home\'s Safe to spend plus the buffer; past months show what carried over', async ({ page }) => {
  await page.clock.install({ time: MID_MONTH });
  await openDemo(page);
  await setState(page, 's.accounts.find((a) => a.spendable).balance += 60000;');
  // Home's number, e.g. "₹2,443".
  const hero = page.locator('.hero-amt .sr-only').first();
  await expect(hero).toHaveText(/₹[1-9]/);
  const homeText = (await hero.textContent()) ?? '';
  // Left to spend = Safe to spend + the safety buffer.
  const safe = Number(homeText.replace(/[^\d]/g, '')) + (await state(page)).settings.buffer;
  const short = safe >= 1e4 ? `₹${Math.round(safe / 1e3)}K` : safe >= 1e3 ? `₹${(safe / 1e3).toFixed(1).replace(/\.0$/, '')}K` : `₹${safe}`;
  await page.locator('nav').getByRole('button', { name: 'You' }).first().click();
  await page.getByRole('button', { name: /Spending history/ }).click();
  const rows = page.getByTestId('month-row');
  await expect(rows.first()).toContainText('so far');
  await expect(rows.first()).toContainText(`${short} left`);
  // A finished month: the money left just before the next payday, which carried into this month.
  const past = await rows.nth(1).textContent();
  expect(past).not.toMatch(/left|saved/);
  expect(past).toMatch(/₹[\d.,]+K? carried/);
});

test('history: the small boxes follow the picked month (came in, invested); peak month stays the year\'s', async ({ page }) => {
  await openHistory(page);
  const short = (n: number) => (n >= 1e5 ? `₹${(n / 1e5).toFixed(n >= 1e6 ? 0 : 1).replace(/\.0$/, '')}L` : n >= 1e3 ? `₹${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '')}K` : `₹${Math.round(n)}`);
  // What came in each month, read from the month list.
  const cameIn = async (mon: string) => {
    const label = (await page.getByTestId('month-row').filter({ hasText: mon }).first().getAttribute('aria-label')) ?? '';
    return Number(label.match(/₹([\d,]+) came in/)![1].replace(/,/g, ''));
  };
  await page.getByRole('radio', { name: /^Sep/ }).click();
  const box = page.getByTestId('tile-in');
  await expect(box).toContainText('Came in · Sep');
  await expect(box).toContainText(short(await cameIn('Sep')));
  // Invested: everything under Investments that month (SIP, RD, FD, PPF, NPS, gold, other).
  const investedIn = async (prefix: string) =>
    (await state(page)).transactions
      .filter((t: { type: string; category: string; direction?: string; date: string }) => t.type === 'transfer' && t.category === 'investments' && t.direction !== 'in' && t.date.startsWith(prefix))
      .reduce((a: number, t: { amount: number }) => a + t.amount, 0);
  const inv = page.getByTestId('tile-invest');
  await expect(inv).toContainText('Invested · Sep');
  await expect(inv).toContainText(short(await investedIn('2026-09')));
  await page.getByRole('radio', { name: /^Aug/ }).click();
  await expect(box).toContainText('Came in · Aug');
  await expect(box).toContainText(short(await cameIn('Aug')));
  // Peak month is the year's, and tapping it opens that month.
  const peak = page.getByTestId('tile-peak');
  await expect(peak).toContainText('Peak month');
  const peakMon = ((await peak.textContent()) ?? '').match(/^(\w{3})/)?.[1] ?? '';
  await peak.click();
  await expect(box).toContainText(`Came in · ${peakMon}`);
});
