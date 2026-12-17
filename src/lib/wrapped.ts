// PULSE Wrapped: the whole year as story slides, like Spotify Wrapped. Worked out on the phone from
// the person's own data (the server can't read it). Only percentages, counts and wins: never a rupee
// amount, so every slide and the share card are safe to screenshot and post.
import type { CategoryId, ISODate, State } from '../types';
import { isAuto } from './auto';
import { categoryName, incomeBetween, investedBetween, isBack, myCost, savedBetween } from './finance';
import { addDays, daysBetween, parseDate } from './format';
import { everyday, FIXED } from './fun';

export interface Wrapped {
  year: number;
  /** The year isn't over yet: counted up to today. */
  partial: boolean;
  /** Days counted: from the first thing logged this year (or 1 Jan) to the end (or today). */
  days: number;
  logged: number;
  /** Enough logged for a real Wrapped. */
  enough: boolean;
  top: { category: CategoryId; name: string; emoji: string; pct: number }[];
  places: { name: string; count: number }[];
  /** Each month's everyday spending next to the busiest month (0–1), Jan to Dec. null: nothing logged yet that month. */
  months: (number | null)[];
  peak: { month: string; pctAbove: number } | null;
  calm: { month: string; pctBelow: number } | null;
  noSpendDays: number;
  bestStreak: number;
  spendiestDay: string | null;
  savedPct: number;
  plansDone: number;
  gullaks: number;
  splits: number;
  splitPeople: number;
  persona: { name: string; emoji: string; line: string; art: ArtKey };
  /** The picture for the top spend slide. */
  topArt: ArtKey;
  chips: string[];
}

const MIN_LOGGED = 20;

/** The pictures Wrapped uses (lib/wrappedArtFiles.ts says which file each one is). */
export type ArtKey = 'opener' | 'food' | 'shopping' | 'travel' | 'fun' | 'ride' | 'calendar' | 'zen' | 'trophy' | 'saver' | 'grinder' | 'goal' | 'main';
const CAT_ART: Record<string, ArtKey> = { food: 'food', delivery: 'food', groceries: 'food', shopping: 'shopping', transport: 'travel', travel: 'travel', entertainment: 'fun' };
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Wrapped is out from 26 December to 31 January (for the year that just ended). */
export const WRAPPED_FROM = '12-26';
export function wrappedYear(today: ISODate): number | null {
  const y = Number(today.slice(0, 4));
  const md = today.slice(5, 10);
  if (md >= WRAPPED_FROM) return y;
  if (md <= '01-31') return y - 1;
  return null;
}

export function buildWrapped(s: State, year: number): Wrapped {
  const jan1 = `${year}-01-01`;
  const dec31 = `${year}-12-31`;
  const partial = s.today < dec31;
  const until = partial ? s.today : dec31;
  const inYear = s.transactions.filter((t) => t.date >= jan1 && t.date <= until);
  const logged = inYear.filter((t) => !isAuto(t) && !t.investmentId);
  // Count from the first day they logged anything this year, so someone who joined in October
  // doesn't get "290 no-spend days".
  const first = logged.reduce<ISODate>((a, t) => (t.date < a ? t.date : a), until);
  const start = first > jan1 ? first : jan1;
  const days = Math.max(1, daysBetween(start, until) + 1);

  // Where it went: everyday spending (not rent, bills, EMIs, subscriptions), money got back taken off.
  const byCat = new Map<CategoryId, number>();
  for (const t of inYear) {
    if (everyday(t)) byCat.set(t.category, (byCat.get(t.category) ?? 0) + myCost(s, t));
    else if (isBack(t) && !FIXED.has(t.category)) byCat.set(t.category, (byCat.get(t.category) ?? 0) - t.amount);
  }
  const cats = [...byCat.entries()].map(([category, amount]) => ({ category, amount: Math.max(0, amount) })).filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = cats.reduce((a, c) => a + c.amount, 0);
  const top = cats.slice(0, 5).map((c) => ({
    category: c.category,
    name: categoryName(s, c.category),
    emoji: s.categories.find((x) => x.id === c.category)?.emoji ?? '✨',
    pct: total > 0 ? Math.round((c.amount / total) * 100) : 0,
  }));

  // Places and apps used most (3+ times).
  const counts = new Map<string, number>();
  for (const t of inYear) {
    if (t.type !== 'expense' || isAuto(t)) continue;
    const name = t.merchant.split(' · ')[0].trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const places = [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, count]) => ({ name, count }));

  // Month by month (only months since they started).
  const raw = MONTHS.map(() => 0);
  for (const t of inYear) if (everyday(t)) raw[Number(t.date.slice(5, 7)) - 1] += myCost(s, t);
  const firstM = Number(start.slice(5, 7)) - 1;
  const lastM = Number(until.slice(5, 7)) - 1;
  const max = Math.max(1, ...raw);
  const months = raw.map((v, i) => (i < firstM || i > lastM ? null : v / max));
  // Whole months only for the busiest and calmest (a month that just started isn't "calm").
  // A month only counts if most of it was tracked (joined on the 20th? that month sits out).
  const lateStart = Number(start.slice(8, 10)) > 10;
  const earlyEnd = partial && Number(until.slice(8, 10)) < 20;
  const full = raw.map((v, i) => ({ v, i })).filter(({ i }) => i >= firstM && i <= lastM && !(earlyEnd && i === lastM) && !(lateStart && i === firstM));
  const spentMonths = full.filter((m) => m.v > 0);
  const avg = spentMonths.length ? spentMonths.reduce((a, m) => a + m.v, 0) / spentMonths.length : 0;
  const hi = [...spentMonths].sort((a, b) => b.v - a.v)[0];
  const lo = [...spentMonths].sort((a, b) => a.v - b.v)[0];
  const peak = spentMonths.length >= 2 && hi && avg > 0 ? { month: MONTHS[hi.i], pctAbove: Math.round(((hi.v - avg) / avg) * 100) } : null;
  const calm = spentMonths.length >= 3 && lo && lo.i !== hi?.i && avg > 0 ? { month: MONTHS[lo.i], pctBelow: Math.round(((avg - lo.v) / avg) * 100) } : null;

  // Habits.
  const spentOn = new Set(inYear.filter(everyday).map((t) => t.date));
  let noSpendDays = 0;
  for (let i = 0; i < days; i++) if (!spentOn.has(addDays(start, i))) noSpendDays++;
  const loggedDays = new Set(logged.map((t) => t.date));
  let bestStreak = 0;
  let run = 0;
  for (let i = 0; i < days; i++) {
    run = loggedDays.has(addDays(start, i)) ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }
  const byDay = new Array(7).fill(0);
  for (const t of inYear.filter(everyday)) byDay[parseDate(t.date).getDay()] += myCost(s, t);
  const maxDay = Math.max(...byDay);
  const spendiestDay = maxDay > 0 ? WEEKDAYS[byDay.indexOf(maxDay)] : null;

  // Wins.
  const earned = incomeBetween(s, jan1, until);
  const savedPct = earned > 0 ? Math.max(0, Math.round(((savedBetween(s, jan1, until) + investedBetween(s, jan1, until)) / earned) * 100)) : 0;
  const yearOf = (p: State['plans'][number]) => [...p.contributions.map((c) => c.date), p.targetDate].some((d) => d >= jan1 && d <= until);
  const plansDone = s.plans.filter((p) => p.status === 'done' && !p.gullak && yearOf(p)).length;
  const gullaks = s.plans.filter((p) => p.gullak && (p.gullak.broken || p.status === 'done') && p.gullak.drops.some((d) => d >= jan1 && d <= until)).length;
  const splitList = s.splits.filter((x) => x.date >= jan1 && x.date <= until);
  const splitPeople = new Set(splitList.flatMap((x) => x.shares.map((sh) => sh.person)).filter((p) => p !== 'me')).size;

  // The money personality: the strongest thing about their year.
  const cat = top[0]?.category;
  const persona =
    savedPct >= 20
      ? { name: 'The Quiet Saver', emoji: '🤫', line: `Saved ${savedPct}% of what came in. No flex, just facts.`, art: 'saver' as ArtKey }
      : noSpendDays >= Math.max(60, days * 0.4)
        ? { name: 'The Zen Monk', emoji: '🧘', line: `${noSpendDays} days without spending a rupee. Unbothered.`, art: 'zen' as ArtKey }
        : bestStreak >= 30
          ? { name: 'The Daily Grinder', emoji: '🔥', line: `${bestStreak} days of logging in a row. Built different.`, art: 'grinder' as ArtKey }
          : cat === 'food' || cat === 'delivery'
            ? { name: 'The Foodie', emoji: '🍜', line: 'Your heart (and money) belongs to food. Valid.', art: 'food' as ArtKey }
            : cat === 'travel' || cat === 'transport'
              ? { name: 'The Wanderer', emoji: '✈️', line: 'Always on the move. Main character on the road.', art: 'travel' as ArtKey }
              : cat === 'shopping'
                ? { name: 'The Cart Collector', emoji: '🛍️', line: 'Add to cart? Say less.', art: 'shopping' as ArtKey }
                : cat === 'entertainment'
                  ? { name: 'The Plan Maker', emoji: '🎉', line: 'Never missed a plan. The group chat thanks you.', art: 'fun' as ArtKey }
                  : plansDone + gullaks > 0
                    ? { name: 'The Goal Getter', emoji: '🎯', line: 'Set it, saved it, done.', art: 'goal' as ArtKey }
                    : { name: 'The Main Character', emoji: '🌟', line: 'You showed up for your money this year.', art: 'main' as ArtKey };

  // Short plain lines for the share card's stickers.
  const chips = [
    ...(top[0] ? [`${top[0].pct}% ${top[0].name.toLowerCase()}`] : []),
    `${noSpendDays} no-spend ${noSpendDays === 1 ? 'day' : 'days'}`,
    ...(bestStreak >= 2 ? [`${bestStreak}-day streak`] : []),
    ...(savedPct >= 5 ? [`saved ${savedPct}%`] : []),
    ...(places[0] ? [`${places[0].name} ×${places[0].count}`] : []),
  ].filter((c, i, a) => a.indexOf(c) === i);
  const topArt: ArtKey = (cat && CAT_ART[cat]) || 'main';

  return { year, partial, days, logged: logged.length, enough: logged.length >= MIN_LOGGED, top, places, months, peak, calm, noSpendDays, bestStreak, spendiestDay, savedPct, plansDone, gullaks, splits: splitList.length, splitPeople, persona, topArt, chips };
}

/** Home: offer the Wrapped while it's out and not watched yet. */
export function wrappedPrompt(s: State): { year: number } | null {
  const year = wrappedYear(s.today);
  if (year == null || s.settings.wrappedSeen === String(year)) return null;
  return buildWrapped(s, year).enough ? { year } : null;
}
