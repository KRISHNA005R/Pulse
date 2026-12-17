import { expect, test, type Page } from '@playwright/test';
import { openDemo, setState, state } from './helpers';

// PULSE Wrapped: the year as story slides, out from 26 December. Opened from Home or from the email.

// A year of logging: Swiggy 3× a month and Uber twice from March, a big October.
const YEAR = `
  s.mode = 'personal';
  s.transactions = s.transactions.filter((t) => t.date < '2026-01-01' || t.date > '2026-12-31');
  let k = 0;
  for (let m = 3; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    for (const d of ['05', '12', '19']) s.transactions.push({ id: 'w' + k++, date: '2026-' + mm + '-' + d, merchant: 'Swiggy', amount: 400, category: 'food', type: 'expense', account: s.accounts[0].id, recurring: false, status: 'completed' });
    for (const d of ['08', '22']) s.transactions.push({ id: 'w' + k++, date: '2026-' + mm + '-' + d, merchant: 'Uber', amount: 200, category: 'transport', type: 'expense', account: s.accounts[0].id, recurring: false, status: 'completed' });
  }
  s.transactions.push({ id: 'wd', date: '2026-10-25', merchant: 'Diwali shopping', amount: 6000, category: 'shopping', type: 'expense', account: s.accounts[0].id, recurring: false, status: 'completed' });
  s.settings.wrappedSeen = undefined;
`;

async function at(page: Page, day: string) {
  await page.clock.install({ time: new Date(`${day}T11:00:00+05:30`) });
  await openDemo(page);
  await setState(page, YEAR);
}

test('Home offers the Wrapped from 26 Dec; it plays through to the share card', async ({ page }) => {
  await at(page, '2026-12-26');
  const offer = page.getByTestId('wrapped-offer');
  await expect(offer).toContainText('Your 2026 Wrapped is here');
  await offer.getByRole('button', { name: /Unwrap it/ }).click();
  const slide = page.getByTestId('wrapped-slide');
  await expect(slide).toHaveAttribute('data-slide', 'open');
  await expect(slide).toContainText('2026');
  const next = page.getByRole('button', { name: 'Next slide' });
  await next.click();
  await expect(slide).toHaveAttribute('data-slide', 'top');
  await expect(slide).toContainText('food');
  await next.click();
  await expect(slide).toHaveAttribute('data-slide', 'places');
  await expect(slide).toContainText('Swiggy');
  await expect(slide).toContainText('30 times');
  await next.click();
  await expect(slide).toHaveAttribute('data-slide', 'months');
  await expect(slide).toContainText('October went off');
  for (const id of ['habits', 'wins', 'persona', 'card']) {
    await next.click();
    await expect(slide).toHaveAttribute('data-slide', id);
  }
  await expect(page.getByTestId('wrapped-card')).toBeVisible();
  await expect(page.getByRole('button', { name: /Save image/ })).toBeVisible();
  // No rupee amounts anywhere in the slides.
  await expect(page.getByTestId('wrapped')).not.toContainText('₹');
  // Watching it means the Home card goes.
  expect((await state(page)).settings.wrappedSeen).toBe('2026');
});

test('the email button opens the Wrapped straight away', async ({ page }) => {
  await at(page, '2026-12-27');
  await page.goto('/?action=wrapped&year=2026&source=wrapped-email');
  await expect(page.getByTestId('wrapped-slide')).toHaveAttribute('data-slide', 'open');
  await expect(page).not.toHaveURL(/action=wrapped/);
});

test('not offered before 26 December', async ({ page }) => {
  await at(page, '2026-12-20');
  await expect(page.getByText('Safe to spend').first()).toBeVisible();
  await expect(page.getByTestId('wrapped-offer')).toHaveCount(0);
});
