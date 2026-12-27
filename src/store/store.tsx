import { addInvites } from '../lib/invites';
import { rescaleShares } from '../lib/splitEdit';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  Account,
  Budget,
  Category,
  CreditCard,
  Debt,
  Door,
  FriendLink,
  Group,
  GroupShare,
  Person,
  Plan,
  Settings,
  Settlement,
  SplitExpense,
  State,
  Subscription,
  Transaction,
  IncomeSource,
  Insurance,
  ISODate,
  Investment,
} from '../types';
import { CATEGORIES, createSeed } from '../data/seed';
import { roundMoney, setCurrency } from '../lib/currency';
import { burst } from '../lib/celebrate';
import { stamp } from '../lib/motion';
import { investmentLabel, kindMeta, maturityDate } from '../lib/invest';
import { INSURANCE_ON } from '../lib/features';
import { streak } from '../lib/streak';
import { markDemo, startStats, track } from '../lib/stats';
import { loadBase, loadSync, merge3, newSyncCode, normalizeCode, pull, push, removeRemote, sameData, saveBase, saveSync, SyncUnavailable } from '../lib/sync';
import { suggestEmoji } from '../lib/lexicon';
import { cleanDemoMix, isDemoUser, looksMixed, stripDemo } from '../lib/demoMix';
import { loadSession } from '../lib/auth';
import { acceptKnock, tidyPeople, applyBox, applyGroup, closeDoor, inGroupOnPulse, deleteGroupChannel, removeGroup, leaveChannel, leaveGroupChannel, mergePeople as mergePeopleIn, newDoor, newShare, unshareGroup as unshareGroupIn, type Box, type BoxItem, type GroupNews, type GroupView } from '../lib/friends';
import { addDays, addMonths, daysBetween, fmtDate, haptic, monthKey, realToday, rupees, uid } from '../lib/format';
import { notePayday, nextCoin, gullakFull } from '../lib/fun';
import { applyBhisi as applyBhisiIn, bhisiLink, createBhisiChannel, dropBhisi, leaveOrDeleteBhisi, seatOf, drawShared, joinBhisiChannel, leaveBhisiForGood, markPaidShared, newBhisiShare, newGhostId, type BhisiInvite, type BhisiNews, type BhisiView } from '../lib/bhisiShare';
import { reminderDeviceId } from '../lib/reminders';
import { chances, currentRound, pickWeighted, inBowl, pot } from '../lib/bhisi';
import { holdingAccounts, mainIncome, applyMoney, balancesFromCopy, refillReserves, nextPayday, budgetFor, budgetState, categoryName, CYCLE_MONTHS, PREMIUM_MONTHS, debtDue, defaultAccount, emiName, emiParts, incomeCategory, investedTotal, netWorth, nextDayOfMonth, planMetrics, prevMonth, safeToSpend, spendLine, spendNow } from '../lib/finance';

// Pure state transitions. Every mutation that moves money goes through applyMoney()
// (lib/finance.ts) so balances, cards, plan pots and loans stay consistent.

/** The demo month is frozen, so nothing is recorded by the calendar there. */
const personal = (s: State) => s.mode === 'personal';

type Draft = (s: State) => void;
function produce(state: State, fn: Draft): State {
  const next = structuredClone(state);
  fn(next);
  return next;
}

export type NewTx = Omit<Transaction, 'id' | 'status'> & { status?: Transaction['status'] };

export interface NewSplit {
  group?: string;
  description: string;
  amount: number;
  paidBy: string;
  date: string;
  mode: SplitExpense['mode'];
  shares: SplitExpense['shares'];
  category: string;
  plan?: string;
  account?: string;
  notes?: string;
}

export interface SyncStatus {
  enabled: boolean;
  code: string | null;
  status: 'idle' | 'syncing' | 'synced' | 'offline' | 'no-server' | 'error';
  lastSync: string | null;
}

export interface Toast {
  id: string;
  text: string;
  tone?: 'good' | 'neutral' | 'heads-up';
  action?: { label: string; run: () => void };
  /** A big emoji shown instead of the check, with a little bounce (🔥, 🎉, 💸). */
  emoji?: string;
}

// ------------------------------------------------------------------

const KEY = 'pulse-state-v1';
/** While someone with their own data explores the demo, their data waits here untouched. */
const STASH = 'pulse-personal-stash-v1';
/** A copy of saved data that couldn't be opened on launch (see load()). */
const UNREADABLE = 'pulse-state-unreadable-v1';
const STASH_BASE = 'pulse-personal-stash-base-v1';
const SYNC_BASE = 'pulse-sync-base-v1';

function readStash(): State | null {
  try {
    const raw = localStorage.getItem(STASH);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function writeStash(s: State | null) {
  try {
    if (s) {
      localStorage.setItem(STASH, JSON.stringify(s));
      // The sync base that goes with it: back from the demo, the parked data merges against the
      // version it last agreed with the account, so nothing synced meanwhile looks deleted.
      const base = localStorage.getItem(SYNC_BASE);
      if (base) localStorage.setItem(STASH_BASE, base);
      else localStorage.removeItem(STASH_BASE);
    } else {
      localStorage.removeItem(STASH);
      localStorage.removeItem(STASH_BASE);
    }
  } catch {
    /* storage unavailable */
  }
}
/** Back from the demo: put back the sync base that goes with the parked data. */
function restoreStashBase() {
  try {
    const base = localStorage.getItem(STASH_BASE);
    if (base) localStorage.setItem(SYNC_BASE, base);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Record every SIP instalment that has fallen due (on or before today) as a transfer
 * from the paying account into the investment account, then move to the next date.
 */
export function processDueInvestments(s: State): Transaction[] {
  const made: Transaction[] = [];
  for (const inv of s.investments ?? []) {
    if (inv.status !== 'active' || !inv.autoDeduct) continue;
    const meta = kindMeta(inv.kind);
    const ends = maturityDate(inv);
    let guard = 0;
    while (inv.nextDate <= s.today && guard++ < 24) {
      // An RD stops once its term is over; nothing more is debited.
      if (meta.recurring && ends && inv.kind === 'rd' && inv.nextDate >= ends) {
        inv.status = 'stopped';
        break;
      }
      // Yearly step-up: on each anniversary of the start date, the instalment grows by stepUp %.
      if (inv.stepUp && inv.stepUp > 0) {
        let base = inv.lastStepUp ?? inv.startDate;
        let g = 0;
        while (addMonths(base, 12) <= inv.nextDate && g++ < 50) {
          base = addMonths(base, 12);
          inv.amount = roundMoney(inv.amount * (1 + inv.stepUp / 100));
        }
        inv.lastStepUp = base;
      }
      const tx: Transaction = {
        // Same id on every device, so two synced phones recording the same debit don't double it.
        id: `sip-${inv.id}-${inv.nextDate}`,
        merchant: investmentLabel(inv),
        amount: inv.amount,
        type: 'transfer',
        direction: 'out',
        toAccount: inv.toAccount,
        category: 'investments',
        date: inv.nextDate,
        account: inv.fromAccount,
        recurring: true,
        status: 'completed',
        investmentId: inv.id,
        notes: inv.platform ? `Auto-debit · ${inv.platform}` : 'Auto-debit',
      };
      s.transactions.unshift(tx);
      applyMoney(s, tx, 1);
      made.push(tx);
      // An FD is paid in once: after that it just sits there until it matures.
      if (!meta.recurring) {
        inv.autoDeduct = false;
        break;
      }
      inv.nextDate = addMonths(inv.nextDate, CYCLE_MONTHS[inv.cycle]);
      if (inv.kind === 'rd' && ends && inv.nextDate >= ends) inv.status = 'stopped';
    }
  }
  return made;
}

/** One EMI as a transaction: the whole EMI leaves the account, and `principal` comes off the loan. */
function emiTx(s: State, d: Debt, date: ISODate, how: string): Transaction {
  const part = emiParts(d);
  const account = d.account && (s.accounts.some((a) => a.id === d.account) || s.cards.some((c) => c.id === d.account)) ? d.account : defaultAccount(s);
  return {
    // Same id on every synced device, so an EMI is never recorded twice.
    id: `emi-${d.id}-${debtDue(s, d)}`,
    merchant: emiName(d),
    amount: part.amount,
    type: 'expense',
    category: 'bills',
    date,
    account,
    recurring: true,
    status: 'completed',
    debtId: d.id,
    principal: part.principal,
    notes: part.interest > 0 ? `${how} · ${rupees(part.principal)} off the loan, ${rupees(part.interest)} interest` : how,
  };
}

/** Record one EMI and move the loan to its next date. Returns nothing if this EMI is already recorded. */
function payEmi(s: State, d: Debt, date: ISODate, how: string): Transaction | null {
  const tx = emiTx(s, d, date, how);
  const fresh = !s.transactions.some((t) => t.id === tx.id);
  if (fresh) {
    s.transactions.unshift(tx);
    applyMoney(s, tx, 1);
  }
  d.nextDate = addMonths(debtDue(s, d), 1);
  return fresh ? tx : null;
}

/**
 * An EMI entry was deleted (dir -1) or put back (dir 1). When it's the loan's latest EMI, the loan's
 * next date moves with it, so that EMI is due again and the debt-free date stays true: deleting the
 * 2 Dec EMI puts ₹3,413 back on the loan and 2 Dec is the next EMI again (not 2 Jan with one missing).
 */
export function stepLoanDate(s: State, tx: Transaction, dir: 1 | -1) {
  const m = tx.debtId ? tx.id.match(/^emi-.+-(\d{4}-\d{2}-\d{2})$/) : null;
  const d = m ? s.debts.find((x) => x.id === tx.debtId) : undefined;
  if (!m || !d?.nextDate) return;
  const due = m[1];
  if (dir === -1 && d.nextDate === addMonths(due, 1)) d.nextDate = due;
  else if (dir === 1 && d.nextDate === due) d.nextDate = addMonths(due, 1);
}

/**
 * Record every loan EMI that has fallen due: the EMI leaves the account it's paid from and the
 * loan goes down by the EMI minus that month's interest. A loan from before this existed starts
 * from its next EMI date, so nothing is back-dated. Loans paid by hand stay due until marked paid.
 */
export function processDueDebts(s: State): Transaction[] {
  const made: Transaction[] = [];
  for (const d of s.debts ?? []) {
    if (!d.nextDate) d.nextDate = nextDayOfMonth(s.today, d.dueDay);
    if (d.autoDebit === false) continue;
    let guard = 0;
    while (d.remaining > 0 && d.nextDate <= s.today && guard++ < 60) {
      const tx = payEmi(s, d, d.nextDate, 'Auto-debit');
      if (tx) made.push(tx);
    }
  }
  return made;
}

/**
 * Bills and subscriptions: on the due date, record the payment from its account and move to the
 * next date. Skipped when the person already logged it themselves around that date. With auto-debit
 * off, a payment that isn't logged stays due until the person marks it paid (paySubscription).
 */
export function processDueSubscriptions(s: State): Transaction[] {
  const made: Transaction[] = [];
  for (const sub of s.subscriptions) {
    const next = (d: ISODate) => (sub.cycle === 'weekly' ? addDays(d, 7) : addMonths(d, sub.cycle === 'yearly' ? 12 : 1));
    const live = sub.status === 'active' || sub.status === 'unknown';
    const auto = live && sub.autoDebit !== false;
    let guard = 0;
    // Without auto-debit a payment due today stays on the list for the day; with it, it's recorded today.
    while ((auto ? sub.nextDate <= s.today : sub.nextDate < s.today) && guard++ < 400) {
      const due = sub.nextDate;
      const id = `due-${sub.id}-${due}`;
      const name = sub.name.trim().toLowerCase();
      const logged = s.transactions.some(
        (t) => t.id === id || (t.type === 'expense' && !t.subscriptionId && Math.abs(daysBetween(t.date, due)) <= 3 && t.merchant.toLowerCase().includes(name)),
      );
      // Paid by hand and not logged yet: it stays due (and counted) until the person marks it paid.
      if (live && !auto && !logged) break;
      if (auto && !logged && sub.amount > 0) {
        const tx: Transaction = {
          id,
          merchant: sub.name,
          amount: sub.amount,
          type: 'expense',
          category: sub.category,
          date: due,
          account: s.accounts.some((a) => a.id === sub.account) || s.cards.some((c) => c.id === sub.account) ? sub.account : defaultAccount(s),
          recurring: true,
          status: 'completed',
          subscriptionId: sub.id,
          notes: 'Recorded automatically on the due date',
        };
        s.transactions.unshift(tx);
        applyMoney(s, tx, 1);
        made.push(tx);
      }
      sub.nextDate = next(due);
    }
  }
  return made;
}

/**
 * A SIP must pay into a holding that exists. If its holding was removed, the instalments had
 * nowhere to land and the Investments screen showed nothing held. Bring the holding back with
 * everything put in through those SIPs.
 */
export function repairHoldings(s: State) {
  for (const inv of s.investments ?? []) {
    if (!inv.toAccount || inv.toAccount.startsWith('pot:') || inv.toAccount === '__new') continue;
    if (s.accounts.some((a) => a.id === inv.toAccount)) continue;
    const balance = (s.investments ?? []).filter((i) => i.toAccount === inv.toAccount).reduce((a, i) => a + investedTotal(s, i), 0);
    s.accounts.push({ id: inv.toAccount, name: inv.platform?.trim() || 'Investments', institution: inv.platform?.trim() || 'Investments', type: 'investment', balance: roundMoney(balance), spendable: false });
  }
}

/** What PULSE recorded by itself the last time it caught up with the calendar, for a note on screen. */
let autoMade: Transaction[] = [];
export function takeAutoMade(): Transaction[] {
  const made = autoMade;
  autoMade = [];
  return made;
}

/**
 * Record every auto-debit insurance premium that has fallen due as an expense, then move the
 * policy to its next due date. Policies paid by hand stay due until the person marks them paid.
 */
export function processDueInsurance(s: State): Transaction[] {
  const made: Transaction[] = [];
  if (!INSURANCE_ON) return made;
  for (const p of s.insurance ?? []) {
    if (!p.autoDebit) continue;
    let guard = 0;
    while (p.nextDate <= s.today && guard++ < 60) {
      const tx = premiumTx(s, p, p.nextDate, 'Premium · auto-debit');
      // Same id on every synced device, so the premium is never recorded twice.
      if (!s.transactions.some((t) => t.id === tx.id)) {
        s.transactions.unshift(tx);
        applyMoney(s, tx, 1);
        made.push(tx);
      }
      p.nextDate = addMonths(p.nextDate, PREMIUM_MONTHS[p.cycle]);
    }
  }
  return made;
}

function premiumTx(s: State, p: Insurance, date: ISODate, notes: string, amount = p.premium): Transaction {
  return {
    id: `ins-${p.id}-${p.nextDate}`,
    merchant: p.name,
    amount,
    type: 'expense',
    category: 'insurance',
    date,
    account: s.accounts.some((a) => a.id === p.account) || s.cards.some((c) => c.id === p.account) ? p.account : defaultAccount(s),
    recurring: true,
    status: 'completed',
    insuranceId: p.id,
    notes,
  };
}

function isState(x: unknown): x is State {
  const s = x as State;
  return !!s && typeof s.today === 'string' && Array.isArray(s.transactions) && Array.isArray(s.accounts) && Array.isArray(s.plans);
}

/**
 * Personal mode follows the real calendar: move "today" forward, roll paydays and
 * renewals that have passed to their next date, and keep a monthly net-worth point.
 */
/** Set when refresh() took a mixed-in demo back out (see lib/demoMix), so the app can say so once. */
let demoMixFixed: null | { restored: boolean } = null;

export function refresh(input: State): State {
  let s = structuredClone(input);
  s.mode = s.mode ?? 'demo';
  // Repair: the demo got into this person's own data. Take it out, and bring back anything it
  // dropped from the other copies on this phone (parked when they opened the demo; last synced).
  const parked = readStash();
  const fixed = cleanDemoMix(s, [parked, loadBase()], loadSession()?.account.name);
  if (fixed) {
    s = fixed;
    demoMixFixed = { restored: !!parked && parked.mode === 'personal' };
  }
  // Older saves: add anything newer versions expect.
  s.investments = s.investments ?? [];
  s.insurance = s.insurance ?? [];
  // These two no longer have a switch in You. Money moments are always on; balances are always shown,
  // so nobody is left stuck with a setting they can't change. The code behind both is kept.
  s.settings.notifications = { ...s.settings.notifications, moments: true };
  s.settings.hideBalances = false;
  s.settings.currency = s.settings.currency ?? 'INR';
  // A new built-in category goes in its usual place (e.g. Delivery apps right after Groceries), not at the end.
  CATEGORIES.forEach((c, i) => {
    if (s.categories.some((x) => x.id === c.id)) return;
    const prev = CATEGORIES.slice(0, i).reverse().find((d) => s.categories.some((x) => x.id === d.id));
    const at = prev ? s.categories.findIndex((x) => x.id === prev.id) + 1 : s.categories.length;
    s.categories.splice(at, 0, structuredClone(c));
  });
  for (const c of s.categories) if (!c.emoji) c.emoji = CATEGORIES.find((d) => d.id === c.id)?.emoji ?? suggestEmoji(c.name);
  repairHoldings(s);
  // Holdings are investments: they never count toward safe-to-spend (some were saved that way before).
  for (const a of holdingAccounts(s)) a.spendable = false;
  refillReserves(s);
  if (s.mode !== 'personal') return s;
  const today = realToday();
  if (today <= s.today && s.today === today) return s;
  const lastMonth = monthKey(prevMonth(today));
  if (monthKey(s.today) < monthKey(today) && !s.netWorthHistory.some((h) => h.month === lastMonth)) {
    s.netWorthHistory.push({ month: lastMonth, value: netWorth(s).total });
  }
  s.today = today;
  for (const i of s.incomes) {
    if (i.cycle === 'monthly' && i.nextDate) {
      let guard = 0;
      while (i.nextDate <= today && guard++ < 60) {
        // Auto-add: record the payday as money in (same id on every synced device).
        const id = `pay-${i.id}-${i.nextDate}`;
        if (i.autoCredit && i.expected > 0 && !s.transactions.some((t) => t.id === id)) {
          if (i === mainIncome(s)) notePayday(s, i.nextDate);
          const tx: Transaction = { id, merchant: i.kind === 'salary' && !/^salary$/i.test(i.name.trim()) ? `Salary · ${i.name}` : i.name, amount: i.expected, type: 'income', category: incomeCategory(i.kind), date: i.nextDate, account: defaultAccount(s), recurring: true, status: 'completed', incomeId: i.id, notes: 'Added automatically on payday' };
          s.transactions.unshift(tx);
          applyMoney(s, tx, 1);
        }
        i.nextDate = addMonths(i.nextDate, 1);
      }
    }
  }
  processDueInvestments(s);
  processDueInsurance(s);
  autoMade = [...processDueDebts(s), ...processDueSubscriptions(s)];
  refillReserves(s);
  return s;
}

function load(): State {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isState(parsed)) {
        const s = refresh(parsed);
        // Copies of the same friend, and names nobody uses, go (lib/friends.ts → tidyPeople).
        tidyPeople(s);
        return s;
      }
    }
  } catch {
    /* storage unavailable, or the saved data couldn't be opened */
  }
  // Saved data that couldn't be opened is put aside before the demo is saved over it, so it can still be recovered.
  if (raw) {
    try {
      localStorage.setItem(UNREADABLE, raw);
    } catch {
      /* storage unavailable */
    }
  }
  // First visit: demo data sits behind the welcome screen until the person chooses.
  return createSeed();
}

/** False when the phone refused to save (usually storage full). */
function save(s: State): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

function useStoreImpl() {
  const [state, setState] = useState<State>(load);
  const ref = useRef(state);
  ref.current = state;
  useEffect(() => startStats(() => ref.current), []);
  // Every amount on screen formats in this currency. The demo is a month in Bengaluru, so it stays in rupees.
  setCurrency(state.mode === 'demo' ? 'INR' : state.settings.currency);
  const [toasts, setToasts] = useState<Toast[]>([]);
  /** True while the person's own data is parked and the demo is showing. */
  const [hasStash, setHasStash] = useState(() => readStash() !== null);

  const commit = useCallback((fn: Draft) => {
    const next = produce(ref.current, fn);
    ref.current = next;
    setState(next);
    return next;
  }, []);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = uid('toast');
    setToasts((xs) => [...xs.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), t.action ? 6000 : 4200);
  }, []);

  // The demo had got mixed into this person's data and was just taken out (see refresh): say so once.
  // With the parked copy used, it has done its job, so it goes (it would only bring back older data).
  useEffect(() => {
    const f = demoMixFixed;
    if (!f) return;
    demoMixFixed = null;
    if (f.restored) {
      writeStash(null);
      setHasStash(false);
      toast({ text: 'Fixed: demo data removed. Your entries are back.', tone: 'good', emoji: '✅' });
    } else toast({ text: 'Fixed: demo data removed from your money.', tone: 'heads-up' });
  }, [state, toast]);

  // PULSE open in two tabs or windows (say the app and a browser tab): they share one saved copy.
  // When the other one saves (opens the demo, comes back, syncs), this one follows it, so an old
  // copy in memory never writes over newer data or ends up mixed with the demo.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STASH || e.key === null) setHasStash(readStash() !== null);
      if ((e.key !== KEY && e.key !== null) || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue);
        if (!isState(parsed) || sameData(parsed, ref.current)) return;
        const next = refresh(parsed);
        ref.current = next;
        setState(next);
      } catch {
        /* not readable: keep what's here */
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // A save the phone refused would otherwise be lost silently at the next reload. Say so once, until saving works again.
  const saveFailed = useRef(false);
  useEffect(() => {
    const ok = save(state);
    if (!ok && !saveFailed.current) toast({ text: 'Couldn’t save. Phone storage may be full.', tone: 'heads-up' });
    saveFailed.current = !ok;
  }, [state, toast]);
  const dismissToast = useCallback((id: string) => setToasts((xs) => xs.filter((x) => x.id !== id)), []);

  // Say what PULSE recorded while the person was away, so a changed balance is never a mystery.
  const sayAutoMade = useCallback(
    (after: number) => {
      const made = takeAutoMade();
      if (!made.length) return 0;
      const text = made.length === 1 ? `${made[0].merchant} ${rupees(made[0].amount)} recorded.` : `${made.length} payments recorded. See Activity.`;
      return window.setTimeout(() => toast({ text, emoji: '🧾' }), after);
    },
    [toast],
  );
  useEffect(() => {
    const t = sayAutoMade(3800);
    return () => window.clearTimeout(t);
  }, [sayAutoMade]);

  // A new day starts at midnight on the phone's own clock: safe to spend, days to payday, bills due
  // and budgets all move with it. An installed app is rarely closed (the phone only puts it to
  // sleep), so it can't wait for the next fresh start: it checks at midnight itself, every minute
  // while it is open, and the moment it comes back to the front.
  useEffect(() => {
    if (state.mode !== 'personal') return;
    const roll = () => {
      const now = ref.current;
      if (now.mode !== 'personal' || now.today === realToday()) return;
      const next = refresh(now);
      ref.current = next;
      setState(next);
      sayAutoMade(900);
    };
    let midnight = 0;
    const arm = () => {
      window.clearTimeout(midnight);
      const d = new Date();
      const wait = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 1).getTime() - d.getTime();
      midnight = window.setTimeout(() => {
        roll();
        arm();
      }, Math.max(1000, wait));
    };
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      roll();
      arm(); // a sleeping phone doesn't run timers, so the one for midnight is set again
    };
    arm();
    const every = window.setInterval(roll, 60_000);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    window.addEventListener('pageshow', wake);
    return () => {
      window.clearTimeout(midnight);
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('pageshow', wake);
    };
  }, [state.mode, sayAutoMade]);

  // ---------- money moments ----------
  const momentAfterExpense = useCallback(
    (next: State, tx: Transaction) => {
      if (!next.settings.notifications.moments) {
        toast({ text: `Added ${tx.merchant}.` });
        return;
      }
      const sts = safeToSpend(next);
      const b = budgetFor(next, tx.category);
      if (tx.type === 'income' && tx.back) {
        const left = b ? budgetState(next, b).left : null;
        const cat = categoryName(next, tx.category).toLowerCase();
        toast({ text: `Got it back. Not income, it comes off your ${cat} spending${left != null && left >= 0 ? `. ${rupees(left)} left in the budget` : ''}.`, tone: 'good', emoji: '↩️' });
        return;
      }
      if (tx.type === 'income') {
        toast({ text: `${tx.category === 'salary' ? 'Your salary landed.' : 'Money in.'} ${spendNow(sts)}`, tone: 'good' });
        return;
      }
      if (tx.type === 'transfer') {
        toast({ text: 'Transfer recorded.' });
        return;
      }
      // (A spend tagged with a plan is money spent on it, not added to it: no "Added to" message.)
      if (b) {
        const st = budgetState(next, b);
        const cat = categoryName(next, b.category).toLowerCase();
        const per = b.period === 'weekly' ? 'weekly' : 'monthly';
        if (st.left >= 0) toast({ text: `Nice. You're still ${rupees(st.left)} under your ${per} ${cat} budget.`, tone: 'good' });
        else toast({ text: `That puts ${cat} ${rupees(-st.left)} over its ${per} budget. ${spendLine(sts)}.`, tone: 'heads-up' });
        return;
      }
      // Paid in cash: say what's left in the wallet, so it's clear which balance moved.
      const from = next.accounts.find((a) => a.id === tx.account);
      toast({ text: from?.type === 'cash' ? `Paid in cash. ${rupees(from.balance)} cash left. ${spendNow(sts)}` : `Added. ${spendNow(sts)}` });
    },
    [toast],
  );

  // ---------- transactions ----------
  const addTransaction = useCallback(
    (input: NewTx, opts: { quiet?: boolean } = {}) => {
      const tx: Transaction = { status: 'completed', ...input, id: uid('t') } as Transaction;
      const before = streak(ref.current);
      if (ref.current.mode === 'personal' && !opts.quiet) track(tx.type === 'income' ? 'income' : 'expense');
      const next = commit((s) => {
        // Salary landing: remember what was left just before it ("survived payday").
        if (tx.type === 'income' && tx.category === 'salary' && tx.date <= s.today && s.mode === 'personal') notePayday(s, tx.date);
        s.transactions.unshift(tx);
        applyMoney(s, tx, 1);
        if (tx.recurring && tx.type === 'expense' && !s.subscriptions.some((x) => x.name.toLowerCase() === tx.merchant.toLowerCase())) {
          s.subscriptions.push({ id: uid('sub'), name: tx.merchant, amount: tx.amount, cycle: 'monthly', nextDate: addMonths(tx.date, 1), category: tx.category, status: 'active', kind: tx.category === 'bills' ? 'bill' : 'subscription', account: tx.account });
        }
      });
      haptic(12);
      if (!opts.quiet) {
        momentAfterExpense(next, tx);
        if (tx.type === 'income' && !tx.back) burst({ kind: 'coins', power: tx.category === 'salary' ? 1.6 : 1 });
        // First thing logged today keeps the streak alive: make it a moment.
        const after = streak(next);
        if (after.today && !before.today && tx.date === next.today && after.count >= 2) {
          window.setTimeout(() => {
            haptic(20);
            burst({ kind: 'fire', power: Math.min(1.8, 0.8 + after.count / 10) });
            toast({ text: after.count >= after.best && after.count > 2 ? `${after.count}-day streak. Your best ever!` : `${after.count}-day streak. Keep it going!`, tone: 'good', emoji: '🔥' });
          }, 650);
        }
      }
      return tx;
    },
    [commit, momentAfterExpense],
  );

  const updateTransaction = useCallback(
    (id: string, patch: Partial<Transaction>) => {
      commit((s) => {
        const tx = s.transactions.find((t) => t.id === id);
        if (!tx) return;
        // A loan EMI's amount changed: the interest part stays, the rest comes off the loan.
        if (tx.debtId && tx.principal != null && patch.amount != null && patch.principal === undefined) {
          patch = { ...patch, principal: roundMoney(Math.max(0, patch.amount - (tx.amount - tx.principal))) };
        }
        applyMoney(s, tx, -1);
        Object.assign(tx, patch);
        applyMoney(s, tx, 1);
        if (patch.recurring && !s.subscriptions.some((x) => x.name.toLowerCase() === tx.merchant.toLowerCase())) {
          s.subscriptions.push({ id: uid('sub'), name: tx.merchant, amount: tx.amount, cycle: 'monthly', nextDate: addMonths(tx.date, 1), category: tx.category, status: 'active', kind: tx.category === 'bills' ? 'bill' : 'subscription', account: tx.account });
        }
        if (tx.splitId) {
          const sp = s.splits.find((x) => x.id === tx.splitId);
          if (sp) {
            sp.category = tx.category;
            sp.plan = tx.plan;
            // The amount or name of a split spend changed: the split follows, with everyone's part kept.
            if (patch.amount != null && patch.amount !== sp.amount) {
              sp.shares = rescaleShares(sp, patch.amount);
              sp.amount = patch.amount;
            }
            if (patch.merchant) sp.description = patch.merchant;
          }
        }
      });
    },
    [commit],
  );

  const deleteTransaction = useCallback(
    (id: string, opts: { quiet?: boolean } = {}) => {
      const before = ref.current;
      const tx = before.transactions.find((t) => t.id === id);
      if (!tx) return;
      commit((s) => {
        const i = s.transactions.findIndex((t) => t.id === id);
        applyMoney(s, s.transactions[i], -1);
        stepLoanDate(s, s.transactions[i], -1);
        s.transactions.splice(i, 1);
        if (tx.splitId) s.splits = s.splits.filter((x) => x.id !== tx.splitId);
      });
      if (opts.quiet) return;
      const split = tx.splitId ? before.splits.find((x) => x.id === tx.splitId) : undefined;
      toast({
        text: tx.debtId && tx.principal ? `EMI deleted. ${rupees(tx.principal)} back on the loan.` : `Deleted ${tx.merchant}.`,
        action: {
          label: 'Undo',
          // Puts back just this entry (and its split), so anything that happened since stays.
          run: () =>
            commit((s) => {
              if (s.transactions.some((t) => t.id === tx.id)) return;
              const back = structuredClone(tx);
              const at = s.transactions.findIndex((t) => t.date <= back.date);
              s.transactions.splice(at < 0 ? s.transactions.length : at, 0, back);
              applyMoney(s, back, 1);
              stepLoanDate(s, back, 1);
              if (split && !s.splits.some((x) => x.id === split.id)) s.splits.unshift(structuredClone(split));
            }),
        },
      });
    },
    [commit, toast],
  );

  // ---------- plans ----------
  const savePlan = useCallback(
    (plan: Omit<Plan, 'id' | 'contributions'> & { id?: string; contributions?: Plan['contributions'] }) => {
      let id = plan.id;
      if (!id && ref.current.mode === 'personal') track('plan');
      commit((s) => {
        if (id) {
          const p = s.plans.find((x) => x.id === id);
          if (p) Object.assign(p, plan);
        } else {
          id = uid('plan');
          s.plans.unshift({ ...plan, id, contributions: plan.contributions ?? (plan.saved ? [{ date: s.today, amount: plan.saved }] : []) } as Plan);
        }
      });
      if (!plan.id) burst({ kind: 'mini', power: 1.1 });
      toast({ text: plan.id ? 'Plan updated.' : `${plan.name} created. Nice.`, tone: 'good', emoji: plan.id ? undefined : plan.icon });
      return id!;
    },
    [commit, toast],
  );

  const deletePlan = useCallback(
    (id: string) => {
      const p = ref.current.plans.find((x) => x.id === id);
      commit((s) => {
        s.plans = s.plans.filter((x) => x.id !== id);
        s.transactions.forEach((t) => {
          if (t.plan === id && t.type !== 'transfer') delete t.plan;
        });
        s.groups.forEach((g) => {
          if (g.plan === id) delete g.plan;
        });
      });
      toast({ text: `${p?.name ?? 'Plan'} deleted.` });
    },
    [commit, toast],
  );

  const contribute = useCallback(
    (planId: string, amount: number, from: string) => {
      const plan = ref.current.plans.find((p) => p.id === planId);
      if (!plan) return;
      const before = planMetrics(ref.current, plan);
      const next = commit((s) => {
        const p = s.plans.find((x) => x.id === planId)!;
        const tx: Transaction = { id: uid('t'), merchant: `Moved to ${p.name}`, amount, type: 'transfer', direction: 'out', toAccount: `pot:${p.id}`, category: 'transfer', date: s.today, account: from, plan: p.id, recurring: false, status: 'completed' };
        s.transactions.unshift(tx);
        applyMoney(s, tx, 1);
        p.contributions.push({ date: s.today, amount });
        p.cycleReserve = Math.max(0, p.cycleReserve - amount);
        if (p.saved >= p.target) p.status = 'done';
      });
      haptic(14);
      const p2 = next.plans.find((x) => x.id === planId)!;
      const m = planMetrics(next, p2);
      burst({ kind: m.tone === 'done' ? 'confetti' : 'mini', power: m.tone === 'done' ? 1.7 : 0.9 });
      // A milestone crossed with this top-up gets its own line, once.
      const mile = [0.75, 0.5, 0.25].find((x) => before.progress < x && m.progress >= x);
      if (m.tone === 'done') stamp('Goal done!', p2.name);
      if (m.tone === 'done') toast({ text: `Your ${p2.name} plan is fully funded!`, tone: 'good', emoji: '🎉' });
      else if (mile) toast({ text: mile === 0.5 ? `Halfway to ${p2.name}. Keep cooking.` : mile === 0.75 ? `75% there. ${p2.name} is so close.` : `A quarter of ${p2.name} done. Solid start.`, tone: 'good', emoji: mile === 0.5 ? '🔥' : mile === 0.75 ? '🚀' : '✨' });
      else if (m.tone === 'ahead') toast({ text: `${rupees(amount)} added. You're ${m.daysAhead} days ahead on ${p2.name}.`, tone: 'good' });
      else if (m.daysAhead > before.daysAhead) toast({ text: `${rupees(amount)} added. ${p2.name} is ${Math.round(m.progress * 100)}% funded.`, tone: 'good' });
      else toast({ text: `${rupees(amount)} added to ${p2.name}.`, tone: 'good' });
    },
    [commit, toast],
  );

  /** Take money back out of a plan (the trip is here, or something came up). */
  const withdrawFromPlan = useCallback(
    (planId: string, amount: number, to: string) => {
      const plan = ref.current.plans.find((p) => p.id === planId);
      if (!plan || amount <= 0) return;
      const amt = roundMoney(Math.min(amount, plan.saved));
      commit((s) => {
        const p = s.plans.find((x) => x.id === planId)!;
        const tx: Transaction = { id: uid('t'), merchant: `Taken from ${p.name}`, amount: amt, type: 'transfer', direction: 'in', toAccount: `pot:${p.id}`, category: 'transfer', date: s.today, account: to, plan: p.id, recurring: false, status: 'completed' };
        s.transactions.unshift(tx);
        applyMoney(s, tx, 1);
      });
      haptic(10);
      toast({ text: `${rupees(amt)} taken from ${plan.name}. It's back in your safe-to-spend.`, tone: 'neutral' });
    },
    [commit, toast],
  );
  /** Turn "keep aside every payday" on (amount > 0) or off (0) straight from the plan screen. */
  const setPlanAutoSave = useCallback(
    (planId: string, every: number) =>
      commit((s) => {
        const p = s.plans.find((x) => x.id === planId);
        if (!p) return;
        p.reserveEvery = roundMoney(Math.max(0, every));
        p.reserveFor = nextPayday(s);
        p.cycleReserve = roundMoney(Math.min(p.reserveEvery, Math.max(0, p.target - p.saved)));
      }),
    [commit],
  );

  // ---------- bhisi ----------
  const createBhisi = useCallback(
    (b: { name: string; emoji: string; amount: number; members: string[]; start: ISODate }) => {
      const id = uid('bh');
      let invited = 0;
      const next = commit((s) => {
        s.bhisis ??= [];
        // On a real account it's shared: friends picked here hold a seat by name until they join with the link.
        const share = s.mode === 'personal' ? newBhisiShare(true) : undefined;
        if (share) {
          share.ghosts = b.members.filter((m) => m !== 'me').map((pid) => ({ id: newGhostId(), name: s.people.find((p) => p.id === pid)?.name ?? 'Friend', pid }));
          share.seats = { [share.mid]: 'me', ...Object.fromEntries(share.ghosts.map((g) => [g.id, g.pid])) };
        }
        s.bhisis.unshift({ id, name: b.name, emoji: b.emoji, amount: roundMoney(b.amount), members: b.members, createdAt: s.today, start: b.start, rounds: b.members.map((_, i) => ({ date: addMonths(b.start, i), paid: [] })), ...(share ? { share } : {}) });
        // Friends picked here get the invite in their PULSE.
        if (share) invited = addInvites(s, 'b', bhisiLink(location.origin, { name: b.name, share }), b.name, b.members.filter((m) => m !== 'me'));
      });
      const made = next.bhisis?.find((x) => x.id === id);
      if (made?.share) void createBhisiChannel(made, reminderDeviceId());
      burst({ kind: 'mini', power: 1.2 });
      toast({ text: next.mode !== 'personal' ? `${b.name} is on.` : invited ? `${b.name} is on. ${invited === 1 ? 'Invite sent.' : `${invited} invites sent.`}` : `${b.name} is on. Invite your friends.`, tone: 'good', emoji: b.emoji });
      return id;
    },
    [commit, toast],
  );
  /** Tick (or untick) who has paid this round. My own payment is recorded as money out. */
  const toggleBhisiPaid = useCallback(
    (id: string, round: number, person: string) => {
      const next = commit((s) => {
        const b = s.bhisis?.find((x) => x.id === id);
        const r = b?.rounds[round];
        if (!b || !r) return;
        const was = r.paid.includes(person);
        const sh = b.share;
        if (sh && person !== 'me') {
          // Shared: only the organiser marks other people, and it travels as their marks.
          if (!sh.owner) return;
          const seat = seatOf(sh, person);
          if (!seat) return;
          sh.marks ??= {};
          const cur = sh.marks[seat] ?? [];
          sh.marks[seat] = was ? cur.filter((x) => x !== round) : [...cur, round];
        }
        r.paid = was ? r.paid.filter((p) => p !== person) : [...r.paid, person];
        // When they paid matters a little: paying early adds luck (lib/bhisi.ts → tickets).
        r.paidAt ??= {};
        if (was) delete r.paidAt[person];
        else r.paidAt[person] = new Date().toISOString();
        if (person !== 'me') return;
        if (was && r.myTx) {
          const tx = s.transactions.find((t) => t.id === r.myTx);
          if (tx) {
            applyMoney(s, tx, -1);
            s.transactions = s.transactions.filter((t) => t.id !== tx.id);
          }
          delete r.myTx;
        } else if (!was && !(r.myTx && s.transactions.some((t) => t.id === r.myTx))) {
          const tx: Transaction = { id: uid('t'), merchant: `Bhisi · ${b.name}`, amount: b.amount, type: 'transfer', direction: 'out', category: 'transfer', date: s.today, account: defaultAccount(s), recurring: false, status: 'completed', notes: `Round ${round + 1} of ${b.rounds.length}` };
          s.transactions.unshift(tx);
          applyMoney(s, tx, 1);
          r.myTx = tx.id;
        }
      });
      // Shared: the server notes the time (its clock decides "early").
      const b = next.bhisis?.find((x) => x.id === id);
      const sh = b?.share;
      if (sh) {
        const seat = seatOf(sh, person);
        if (seat && (person === 'me' || sh.owner)) void markPaidShared(sh, round, seat, !!b.rounds[round]?.paid.includes(person));
      }
    },
    [commit],
  );
  /** Draw the lucky chit for the current round. Returns the winner's person id. */
  const drawBhisi = useCallback(
    (id: string): string | undefined => {
      const b0 = ref.current.bhisis?.find((x) => x.id === id);
      if (!b0) return;
      const i = currentRound(b0);
      const bowl = inBowl(b0);
      if (i === undefined || !bowl.length) return;
      // Same luck rule as the server: paying early adds tickets, nobody is guaranteed.
      const odds = Object.fromEntries(chances(b0, i).map((c) => [c.id, c.tickets]));
      const winner = pickWeighted(bowl.map((m) => ({ id: m, w: odds[m] ?? 4 })));
      commit((s) => {
        const b = s.bhisis!.find((x) => x.id === id)!;
        const r = b.rounds[i];
        r.winner = winner;
        r.drawnAt = s.today;
        r.at = new Date().toISOString();
        r.drawnBy = 'me';
        r.pool = bowl.length;
        r.odds = odds;
        r.seen = true;
        if (winner === 'me') {
          const tx: Transaction = { id: uid('t'), merchant: `Bhisi won · ${b.name}`, amount: pot(b), type: 'transfer', direction: 'in', category: 'transfer', date: s.today, account: defaultAccount(s), recurring: false, status: 'completed', notes: `Round ${i + 1} of ${b.rounds.length}` };
          s.transactions.unshift(tx);
          applyMoney(s, tx, 1);
          r.wonTx = tx.id;
        }
      });
      return winner;
    },
    [commit],
  );
  /** Shared bhisi: the server draws the chit. Resolves with the winner here, or why it didn't happen. */
  const drawBhisiShared = useCallback(
    async (id: string): Promise<{ winner?: string; error?: string }> => {
      const b = ref.current.bhisis?.find((x) => x.id === id);
      const round = b ? b.rounds.findIndex((r) => !r.winner) : -1;
      if (!b?.share || round < 0) return { error: 'Nothing to draw.' };
      const res = await drawShared(ref.current, b, round, reminderDeviceId());
      if (!res.ok) return { error: res.error };
      let winner: string | undefined;
      commit((s) => {
        applyBhisiIn(s, id, res.view);
        const bb = s.bhisis!.find((x) => x.id === id)!;
        winner = bb.share!.seats[res.winner];
        bb.rounds[round].seen = true;
      });
      return { winner };
    },
    [commit],
  );
  const applyBhisiView = useCallback(
    (id: string, view: BhisiView) => {
      let out: { news: BhisiNews[] } = { news: [] };
      commit((s) => void (out = applyBhisiIn(s, id, view)));
      return out;
    },
    [commit],
  );
  const bhisiGone = useCallback(
    (id: string, why: string) => {
      // Deleted by the organiser, or I'm out: it goes from here too. Money already recorded stays in Activity.
      commit((s) => (dropBhisi(s, id), tidyPeople(s)));
      if (why) toast({ text: why });
    },
    [commit, toast],
  );
  const bhisiNews = useCallback(
    (id: string, news: BhisiNews[]) => {
      const b = ref.current.bhisis?.find((x) => x.id === id);
      if (!b) return;
      const last = news[news.length - 1];
      const who = last.winner === 'me' ? 'You' : ref.current.people.find((p) => p.id === last.winner)?.short ?? 'Someone';
      if (last.winner === 'me') {
        burst({ kind: 'confetti', power: 1.8 });
        toast({ text: `Your chit came out! You won round ${last.round + 1} of ${b.name}.`, tone: 'good', emoji: '🎉' });
      } else toast({ text: `${who} won round ${last.round + 1} of ${b.name}. Tap the bhisi to watch the chit.`, emoji: '🏺' });
    },
    [toast],
  );
  /** Organiser: this round's pot has gone to the winner (paid outside PULSE, by UPI or cash). */
  const markPotSent = useCallback(
    (id: string, round: number) =>
      commit((s) => {
        const r = s.bhisis?.find((x) => x.id === id)?.rounds[round];
        if (r) r.potSent = true;
      }),
    [commit],
  );
  const markRoundSeen = useCallback(
    (id: string, round: number) =>
      commit((s) => {
        const r = s.bhisis?.find((x) => x.id === id)?.rounds[round];
        if (r) r.seen = true;
      }),
    [commit],
  );
  /** Opened someone's bhisi link: take a seat. The rest arrives with the next sync. */
  const joinBhisi = useCallback(
    async (inv: BhisiInvite): Promise<{ id?: string; error?: string }> => {
      const have = ref.current.bhisis?.find((x) => x.share?.bid === inv.bid);
      if (have) return { id: have.id };
      const res = await joinBhisiChannel(inv, reminderDeviceId());
      if (!res.ok) return { error: res.error };
      const id = uid('bh');
      commit((s) => {
        s.bhisis ??= [];
        s.bhisis.unshift({ id, name: inv.name || 'Bhisi', emoji: '🏺', amount: 0, members: ['me'], createdAt: s.today, rounds: [], share: res.share });
      });
      toast({ text: `You’re in ${inv.name || 'the bhisi'}. Your chit is in the matka 🤞`, tone: 'good' });
      return { id };
    },
    [commit, toast],
  );
  const deleteBhisi = useCallback(
    (id: string) => {
      const b = ref.current.bhisis?.find((x) => x.id === id);
      // Sent now, or with the next sync if the phone is offline (lib/bhisiShare.ts → outbox).
      if (b?.share) void leaveOrDeleteBhisi(b.share);
      commit((s) => (dropBhisi(s, id), tidyPeople(s)));
      if (b) toast({ text: b.share && !b.share.owner ? `You left ${b.name}. Money already recorded stays in Activity.` : `${b.name} deleted. Money already recorded stays in Activity.` });
    },
    [commit, toast],
  );

  /** A new feature was tried: the "New in PULSE" card counts it. */
  const markTried = useCallback(
    (key: string) =>
      commit((s) => {
        const t = s.settings.newTried ?? [];
        if (!t.includes(key)) s.settings.newTried = [...t, key];
      }),
    [commit],
  );

  // ---------- gullak ----------
  const startGullak = useCallback(
    (g: { name: string; mode: 'fixed' | 'rising'; step: number; days: number; target: number }) => {
      const id = uid('plan');
      commit((s) => {
        s.plans.unshift({ id, name: g.name, icon: '🏺', kind: 'goal', target: g.target, saved: 0, startDate: s.today, targetDate: addDays(s.today, g.days), status: 'active', categories: [], cycleReserve: 0, contributions: [], gullak: { mode: g.mode, step: g.step, days: g.days, drops: [] } });
      });
      burst({ kind: 'mini', power: 1.2 });
      toast({ text: `${g.name} is ready. Drop your first coin today.`, tone: 'good', emoji: '🏺' });
      return id;
    },
    [commit, toast],
  );
  /** Drop today's coin into a gullak: money moves from the account into the gullak plan. */
  const dropCoin = useCallback(
    (planId: string) => {
      const p0 = ref.current.plans.find((p) => p.id === planId);
      const g = p0?.gullak;
      if (!p0 || !g || g.drops.includes(ref.current.today) || gullakFull(g)) return;
      const coin = nextCoin(g);
      commit((s) => {
        const p = s.plans.find((x) => x.id === planId)!;
        const tx: Transaction = { id: uid('t'), merchant: `Coin in ${p.name}`, amount: coin, type: 'transfer', direction: 'out', toAccount: `pot:${p.id}`, category: 'transfer', date: s.today, account: defaultAccount(s), plan: p.id, recurring: false, status: 'completed' };
        s.transactions.unshift(tx);
        applyMoney(s, tx, 1);
        p.contributions.push({ date: s.today, amount: coin });
        p.gullak!.drops.push(s.today);
      });
      haptic(16);
      return coin;
    },
    [commit],
  );
  const breakGullak = useCallback(
    (planId: string) =>
      commit((s) => {
        const p = s.plans.find((x) => x.id === planId);
        if (!p?.gullak) return;
        p.gullak.broken = true;
        p.status = 'done';
      }),
    [commit],
  );

  // ---------- guess the bill ----------
  const saveGuess = useCallback(
    (g: { week: ISODate; cat: string; guess: number; actual: number }) =>
      commit((s) => {
        s.guesses ??= [];
        if (!s.guesses.some((x) => x.week === g.week)) s.guesses.push(g);
        if (s.guesses.length > 60) s.guesses.splice(0, s.guesses.length - 60);
      }),
    [commit],
  );

  // ---------- budgets ----------
  const saveBudget = useCallback(
    (b: Omit<Budget, 'id'> & { id?: string }) => {
      if (!b.id && ref.current.mode === 'personal') track('budget');
      commit((s) => {
        if (b.id) Object.assign(s.budgets.find((x) => x.id === b.id)!, b);
        else s.budgets.push({ ...b, id: uid('b') } as Budget);
      });
      toast({ text: b.id ? 'Budget updated.' : 'Budget created.' });
    },
    [commit, toast],
  );
  const deleteBudget = useCallback((id: string) => commit((s) => void (s.budgets = s.budgets.filter((x) => x.id !== id))), [commit]);

  // ---------- subscriptions ----------
  const saveSubscription = useCallback(
    (sub: Omit<Subscription, 'id'> & { id?: string }) => {
      let made: Transaction[] = [];
      let id = sub.id;
      commit((s) => {
        // A date in the past means "it was due then": start from the next time it comes round, never back-date.
        const data = { ...sub };
        let guard = 0;
        while (data.nextDate < s.today && guard++ < 400) data.nextDate = data.cycle === 'weekly' ? addDays(data.nextDate, 7) : addMonths(data.nextDate, data.cycle === 'yearly' ? 12 : 1);
        if (data.id) Object.assign(s.subscriptions.find((x) => x.id === data.id)!, data);
        else {
          id = uid('sub');
          s.subscriptions.push({ ...data, id } as Subscription);
        }
        made = personal(s) ? processDueSubscriptions(s) : [];
      });
      const paid = made.find((t) => t.subscriptionId === id);
      toast({ text: paid ? `${sub.name} saved. Today's ${rupees(paid.amount)} is recorded.` : sub.id ? 'Saved.' : `${sub.name} added. It's now counted in safe-to-spend.` });
    },
    [commit, toast],
  );
  const setSubStatus = useCallback(
    (id: string, status: Subscription['status']) => {
      commit((s) => {
        const x = s.subscriptions.find((y) => y.id === id);
        if (x) x.status = status;
      });
    },
    [commit],
  );
  const deleteSubscription = useCallback((id: string) => commit((s) => void (s.subscriptions = s.subscriptions.filter((x) => x.id !== id))), [commit]);
  /** "Mark as paid" for a bill that isn't on auto-debit: record this payment now and move to the next date. */
  const paySubscription = useCallback(
    (id: string) => {
      let tx: Transaction | null = null;
      const next = commit((s) => {
        const sub = s.subscriptions.find((x) => x.id === id);
        if (!sub) return;
        // Same id as an automatic payment for this date, so synced devices never record it twice.
        const txId = `due-${sub.id}-${sub.nextDate}`;
        if (!s.transactions.some((t) => t.id === txId)) {
          tx = { id: txId, merchant: sub.name, amount: sub.amount, type: 'expense', category: sub.category, date: s.today, account: s.accounts.some((a) => a.id === sub.account) || s.cards.some((c) => c.id === sub.account) ? sub.account : defaultAccount(s), recurring: true, status: 'completed', subscriptionId: sub.id, notes: 'Marked as paid' };
          s.transactions.unshift(tx);
          applyMoney(s, tx, 1);
        }
        sub.nextDate = sub.cycle === 'weekly' ? addDays(sub.nextDate, 7) : addMonths(sub.nextDate, sub.cycle === 'yearly' ? 12 : 1);
      });
      haptic(12);
      const paid = tx as Transaction | null;
      toast(paid ? { text: `${paid.merchant} recorded. ${spendLine(safeToSpend(next))}.`, tone: 'good' } : { text: 'That payment was already recorded.' });
    },
    [commit, toast],
  );

  // ---------- social ----------
  const addPerson = useCallback(
    (name: string): Person => {
      const clean = name.trim();
      const p: Person = { id: uid('p'), name: clean, short: clean.split(' ')[0], hue: Math.floor(Math.random() * 360) };
      commit((s) => void s.people.push(p));
      return p;
    },
    [commit],
  );

  /** A friend's UPI ID typed in Settle up ('' removes it). */
  const setPersonUpi = useCallback(
    (personId: string, upi: string) =>
      commit((s) => {
        const p = s.people.find((x) => x.id === personId);
        if (!p) return;
        if (upi) Object.assign(p, { upi, upiTyped: true });
        else {
          delete p.upi;
          delete p.upiTyped;
        }
      }),
    [commit],
  );

  // ---------- friends on PULSE (lib/friends.ts) ----------
  /** Connect a person to a shared channel. With no id, a new person is made with that name. */
  const linkPerson = useCallback(
    (personId: string | null, name: string, link: FriendLink): string => {
      let id = personId ?? '';
      commit((s) => {
        let p = s.people.find((x) => x.id === personId);
        if (!p) {
          const clean = name.trim() || 'Friend';
          p = { id: uid('p'), name: clean, short: clean.split(' ')[0], hue: Math.floor(Math.random() * 360) };
          s.people.push(p);
        }
        p.link = link;
        id = p.id;
      });
      return id;
    },
    [commit],
  );
  /** Make the data match what a connected friend has published. Returns what was new. */
  const applyFriendBox = useCallback(
    (personId: string, box: Box): BoxItem[] => {
      let fresh: BoxItem[] = [];
      commit((s) => void (fresh = applyBox(s, personId, box)));
      return fresh;
    },
    [commit],
  );
  const markFriendJoined = useCallback(
    (personId: string) =>
      commit((s) => {
        const p = s.people.find((x) => x.id === personId);
        if (p?.link) p.link.status = 'linked';
      }),
    [commit],
  );
  /** Disconnect: what the friend shared stays here as ordinary history, and nothing more is exchanged. */
  const unlinkPerson = useCallback(
    (personId: string, deleted?: boolean) =>
      commit((s) => {
        const p = s.people.find((x) => x.id === personId);
        const chan = p?.link?.chan;
        if (!p || !chan) return;
        delete p.link;
        // They deleted their PULSE account: no longer a friend. With no history together, the name goes too.
        if (deleted) {
          delete p.uid;
          delete p.upi;
          const used =
            s.splits.some((x) => x.paidBy === personId || x.shares.some((y) => y.person === personId)) ||
            s.settlements.some((x) => x.from === personId || x.to === personId) ||
            s.groups.some((g) => g.members.includes(personId)) ||
            (s.bhisis ?? []).some((b) => b.members.includes(personId)) ||
            s.transactions.some((t) => t.people?.includes(personId));
          if (!used) s.people = s.people.filter((x) => x.id !== personId);
        }
        // No longer connected: their photo goes, unless a shared group still brings it.
        if (!s.groups.some((g) => inGroupOnPulse(g, personId))) {
          delete p.photo;
          delete p.gif;
        }
        for (const x of s.splits) if (x.remote === chan) delete x.remote;
        for (const x of s.settlements) if (x.remote === chan) delete x.remote;
      }),
    [commit],
  );
  /** My own PULSE link: one link for everybody. Made the first time it's asked for. */
  const ensureDoor = useCallback((): Door => {
    let d = ref.current.user.door;
    if (!d) {
      const fresh = newDoor();
      d = fresh;
      commit((s) => void (s.user.door = fresh));
    }
    return d;
  }, [commit]);
  /** A new link. The old one stops working; people already connected stay connected. */
  const resetDoor = useCallback((): Door => {
    const old = ref.current.user.door;
    if (old) void closeDoor(old);
    const fresh = newDoor();
    commit((s) => void (s.user.door = fresh));
    return fresh;
  }, [commit]);
  /** Someone opened my link. They become a new person here, or take their old place if they were here before. */
  const friendKnocked = useCallback(
    (name: string, link: FriendLink, theirUid?: string): string => {
      let id = '';
      commit((s) => void (id = acceptKnock(s, name, link, theirUid, uid('p'))));
      return id;
    },
    [commit],
  );
  /** Two names are the same person: fold `fromId` into `intoId`. */
  const mergePeople = useCallback(
    (fromId: string, intoId: string) => {
      const into = ref.current.people.find((p) => p.id === intoId);
      commit((s) => mergePeopleIn(s, fromId, intoId));
      toast({ text: `Merged. Everything is under ${into?.short ?? 'one name'} now.`, tone: 'good' });
    },
    [commit, toast],
  );

  // ---------- shared groups (lib/friends.ts) ----------
  /** Start sharing a group with a link. Returns its keys (the ones it already has, if it's shared). */
  const shareGroup = useCallback(
    (groupId: string): GroupShare | null => {
      let share: GroupShare | null = null;
      commit((s) => {
        const g = s.groups.find((x) => x.id === groupId);
        if (!g) return;
        if (!g.shared) g.shared = newShare(s.today);
        share = structuredClone(g.shared);
      });
      return share;
    },
    [commit],
  );
  /** I opened a group's link: the group appears here, and the next sync fills it in. */
  const joinGroup = useCallback(
    (name: string, emoji: string, share: GroupShare): string => {
      const id = uid('g');
      commit((s) => void s.groups.unshift({ id, name: name.trim() || 'Group', emoji, members: ['me'], createdAt: s.today, shared: share }));
      return id;
    },
    [commit],
  );
  const applyGroupView = useCallback(
    (groupId: string, view: GroupView): GroupNews[] => {
      let news: GroupNews[] = [];
      commit((s) => void (news = applyGroup(s, groupId, view)));
      return news;
    },
    [commit],
  );
  /** Stop sharing on this phone. The group and its history stay as an ordinary group. */
  const unshareGroup = useCallback((groupId: string) => commit((s) => unshareGroupIn(s, groupId)), [commit]);
  /** Delete a group: its expenses and who-owes-what go with it. Shared groups also stop being shared. */
  const deleteGroup = useCallback(
    (groupId: string) => {
      const g = ref.current.groups.find((x) => x.id === groupId);
      if (!g) return;
      if (g.shared && personal(ref.current)) void deleteGroupChannel(g.shared);
      commit((s) => (removeGroup(s, groupId), tidyPeople(s)));
      toast({ text: `${g.name} deleted.` });
    },
    [commit, toast],
  );
  const setGroupClosed = useCallback(
    (groupId: string, closed: boolean) =>
      commit((s) => {
        const sh = s.groups.find((x) => x.id === groupId)?.shared;
        if (!sh) return;
        if (closed) sh.closed = true;
        else delete sh.closed;
      }),
    [commit],
  );
  /** New name or icon for a group. In a shared group, the owner's name reaches everyone on the next sync. */
  const renameGroup = useCallback(
    (groupId: string, name: string, emoji: string) => {
      const clean = name.trim().slice(0, 40);
      if (!clean) return;
      commit((s) => {
        const g = s.groups.find((x) => x.id === groupId);
        if (!g) return;
        g.name = clean;
        g.emoji = emoji;
      });
      toast({ text: 'Group updated.', tone: 'good' });
    },
    [commit, toast],
  );
  /** Add someone to a group by name (someone who isn't on PULSE). */
  const addGroupMember = useCallback(
    (groupId: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      commit((s) => {
        const g = s.groups.find((x) => x.id === groupId);
        if (!g) return;
        const p: Person = { id: uid('p'), name: clean, short: clean.split(' ')[0], hue: Math.floor(Math.random() * 360) };
        s.people.push(p);
        g.members.push(p.id);
      });
    },
    [commit],
  );

  /** A friend marked a payment between us: move the money in or out of one of my accounts too. */
  const bankSettlement = useCallback(
    (id: string, accountId?: string) => {
      commit((s) => {
        const st = s.settlements.find((x) => x.id === id);
        if (!st || st.banked) return;
        const other = st.from === 'me' ? st.to : st.from;
        const person = s.people.find((p) => p.id === other);
        const tx: Transaction = { id: uid('t'), merchant: person?.name ?? 'Settle up', amount: st.amount, type: 'transfer', direction: st.from === 'me' ? 'out' : 'in', category: 'transfer', date: s.today, account: accountId ?? defaultAccount(s), people: [other], notes: 'Settled up', recurring: false, status: 'completed' };
        s.transactions.unshift(tx);
        applyMoney(s, tx, 1);
        st.banked = true;
      });
      haptic(12);
      toast({ text: 'Balance updated.', tone: 'good' });
    },
    [commit, toast],
  );

  const addGroup = useCallback(
    (g: Omit<Group, 'id' | 'createdAt'>) => {
      const id = uid('g');
      commit((s) => void s.groups.unshift({ ...g, id, createdAt: s.today }));
      toast({ text: `${g.name} is ready. Add the first expense.` });
      return id;
    },
    [commit, toast],
  );

  const addSplit = useCallback(
    (input: NewSplit) => {
      const id = uid('s');
      if (ref.current.mode === 'personal') track('split');
      const next = commit((s) => {
        let transactionId: string | undefined;
        if (input.paidBy === 'me') {
          const tx: Transaction = {
            id: uid('t'),
            merchant: input.description,
            amount: input.amount,
            type: 'expense',
            category: input.category,
            date: input.date,
            account: input.account ?? defaultAccount(s),
            plan: input.plan,
            people: input.shares.map((x) => x.person).filter((p) => p !== 'me'),
            notes: input.notes,
            recurring: false,
            status: 'completed',
            splitId: id,
          };
          s.transactions.unshift(tx);
          applyMoney(s, tx, 1);
          transactionId = tx.id;
        }
        s.splits.unshift({ id, group: input.group, description: input.description, amount: input.amount, paidBy: input.paidBy, date: input.date, mode: input.mode, shares: input.shares, category: input.category, plan: input.plan, transactionId });
      });
      haptic(12);
      const mine = input.shares.find((x) => x.person === 'me')?.amount ?? 0;
      const sts = safeToSpend(next);
      toast({
        text: input.paidBy === 'me' ? `Split saved. Your share is ${rupees(mine)}. ${spendLine(sts)}.` : `Split saved. You owe ${rupees(mine)} for this.`,
        tone: 'good',
      });
      return id;
    },
    [commit, toast],
  );

  /**
   * Record settle-ups made in one go (one per group the money was owed in, say). Each one is its own
   * entry, so every group and the person's own balance all show it.
   */
  const recordSettlement = useCallback(
    (st: Omit<Settlement, 'id' | 'date'> | Omit<Settlement, 'id' | 'date'>[], accountId?: string) => {
      const list = (Array.isArray(st) ? st : [st]).filter((x) => x.amount > 0);
      if (!list.length) return;
      commit((s) => {
        for (const one of list) settleOne(s, one, accountId);
      });
      haptic(14);
      burst({ kind: 'mini', power: 1 });
      toast({ text: 'Settled. Balances updated.', tone: 'good', emoji: '🤝' });
    },
    [commit, toast],
  );
  /**
   * Remove a split I recorded. One I paid goes with its spend (the money comes back to the account);
   * Undo puts both back. A friend's entry can only be removed by them.
   */
  const deleteSplit = useCallback(
    (id: string) => {
      const sp = ref.current.splits.find((x) => x.id === id);
      if (!sp || sp.remote) return;
      const tx = sp.transactionId ? ref.current.transactions.find((t) => t.id === sp.transactionId) : undefined;
      const before = ref.current;
      commit((s) => {
        s.splits = s.splits.filter((x) => x.id !== id);
        const i = tx ? s.transactions.findIndex((t) => t.id === tx.id) : -1;
        if (i >= 0) {
          applyMoney(s, s.transactions[i], -1);
          s.transactions.splice(i, 1);
        }
      });
      haptic(10);
      toast({
        text: `${sp.description} removed.`,
        action: {
          label: 'Undo',
          run: () =>
            commit((s) => {
              if (s.splits.some((x) => x.id === id)) return;
              s.splits.unshift(structuredClone(sp));
              const old = tx && before.transactions.find((t) => t.id === tx.id);
              if (old && !s.transactions.some((t) => t.id === old.id)) {
                const back = structuredClone(old);
                s.transactions.unshift(back);
                applyMoney(s, back, 1);
              }
            }),
        },
      });
    },
    [commit, toast],
  );
  /** Someone in a shared group says a name they typed is me: I say yes (it becomes mine) or no (never asked again). */
  const answerNameAsk = useCallback(
    (groupId: string, ghost: string, mine: boolean) =>
      commit((s) => {
        const sh = s.groups.find((g) => g.id === groupId)?.shared;
        if (!sh) return;
        if (mine && !sh.claim) sh.claim = ghost;
        if (!mine) sh.notMe = [...new Set([...(sh.notMe ?? []), ghost])].slice(-50);
        sh.asks = (sh.asks ?? []).filter((a) => a.ghost !== ghost);
        if (!sh.asks.length) delete sh.asks;
      }),
    [commit],
  );
  /** Invite friends to a group or a bhisi (lib/invites.ts). How many were invited. */
  const sendInvites = useCallback(
    (k: 'g' | 'b', url: string, name: string, to: string[]) => {
      let n = 0;
      if (ref.current.mode !== 'personal') return 0;
      commit((s) => {
        n = addInvites(s, k, url, name, to);
      });
      return n;
    },
    [commit],
  );
  const answerInvite = useCallback(
    (id: string, done: 'joined' | 'no') =>
      commit((s) => {
        const x = s.invites?.find((y) => y.id === id);
        if (x) x.done = done;
      }),
    [commit],
  );
  /** Friends made by request (lib/people.ts): their entries and channels. Only ever the person's own data. */
  const peopleUpdate = useCallback(
    (fn: (s: State) => void) => {
      if (ref.current.mode !== 'personal') return;
      commit(fn);
    },
    [commit],
  );
  /** Change a split I recorded: its name and total. Everyone keeps their part; the spend follows. */
  const editSplit = useCallback(
    (id: string, patch: { description?: string; amount?: number }) => {
      const sp0 = ref.current.splits.find((x) => x.id === id);
      if (!sp0 || sp0.remote) return;
      const amount = patch.amount != null && patch.amount > 0 ? roundMoney(patch.amount) : sp0.amount;
      const description = patch.description?.trim() || sp0.description;
      let mine = 0;
      commit((s) => {
        const sp = s.splits.find((x) => x.id === id);
        if (!sp) return;
        if (amount !== sp.amount) sp.shares = rescaleShares(sp, amount);
        sp.amount = amount;
        sp.description = description;
        mine = sp.shares.find((x) => x.person === 'me')?.amount ?? 0;
        const tx = sp.transactionId ? s.transactions.find((t) => t.id === sp.transactionId) : undefined;
        if (tx) {
          applyMoney(s, tx, -1);
          tx.amount = amount;
          tx.merchant = description;
          applyMoney(s, tx, 1);
        }
      });
      haptic(10);
      toast({ text: mine ? `Saved. Your share is ${rupees(mine)}.` : 'Saved.', tone: 'good' });
    },
    [commit, toast],
  );
  /** One settle-up: the record, and the money moving in or out of the account. */
  const settleOne = (s: State, st: Omit<Settlement, 'id' | 'date'>, accountId?: string) => {
    const account = accountId ?? defaultAccount(s);
    s.settlements.unshift({ ...st, id: uid('st'), date: s.today });
    const other = st.from === 'me' ? st.to : st.from;
    const person = s.people.find((p) => p.id === other);
    const g = s.groups.find((x) => x.id === st.group);
    const tx: Transaction = {
      id: uid('t'),
      merchant: person?.name ?? 'Settle up',
      amount: st.amount,
      type: 'transfer',
      direction: st.from === 'me' ? 'out' : 'in',
      category: 'transfer',
      date: s.today,
      account,
      people: [other],
      notes: `Settled up${g ? ` · ${g.name}` : ''}`,
      recurring: false,
      status: 'completed',
    };
    s.transactions.unshift(tx);
    applyMoney(s, tx, 1);
  };

  // ---------- misc ----------
  const updateSettings = useCallback((patch: Partial<Settings>) => commit((s) => void Object.assign(s.settings, patch)), [commit]);
  const updateUser = useCallback((patch: Partial<State['user']>) => commit((s) => void Object.assign(s.user, patch)), [commit]);
  const saveCategory = useCallback(
    (c: Category) =>
      commit((s) => {
        const ex = s.categories.find((x) => x.id === c.id);
        if (ex) Object.assign(ex, c);
        else s.categories.push(c);
      }),
    [commit],
  );
  const deleteCategory = useCallback(
    (id: string) => {
      const c = ref.current.categories.find((x) => x.id === id);
      commit((s) => {
        s.categories = s.categories.filter((x) => x.id !== id);
        const fallback = c?.kind === 'income' ? 'income-other' : 'other';
        s.transactions.forEach((t) => {
          if (t.category === id) t.category = fallback;
        });
        s.splits.forEach((t) => {
          if (t.category === id) t.category = fallback;
        });
        s.subscriptions.forEach((t) => {
          if (t.category === id) t.category = fallback;
        });
        s.budgets = s.budgets.filter((b) => b.category !== id);
      });
      toast({ text: `${c?.name ?? 'Category'} removed. Its transactions moved to ${c?.kind === 'income' ? 'Other income' : 'Other'}.` });
    },
    [commit, toast],
  );
  const saveIncome = useCallback(
    (inc: Omit<IncomeSource, 'id'> & { id?: string }) => {
      commit((s) => {
        let id = inc.id;
        if (id) Object.assign(s.incomes.find((x) => x.id === id)!, inc);
        else {
          id = uid('inc');
          s.incomes.push({ ...inc, id } as IncomeSource);
        }
        // Only one main payday.
        if (inc.main) for (const x of s.incomes) if (x.id !== id && x.main) x.main = undefined;
      });
      toast({ text: 'Income source saved.' });
    },
    [commit, toast],
  );
  /** Remove an income source. Money already received from it stays in your history. */
  const deleteIncome = useCallback(
    (id: string) => {
      const inc = ref.current.incomes.find((x) => x.id === id);
      const before = ref.current;
      commit((s) => void (s.incomes = s.incomes.filter((x) => x.id !== id)));
      toast({
        text: `${inc?.name ?? 'Income source'} removed. Past payments stay in your history.`,
        action: {
          label: 'Undo',
          run: () => {
            ref.current = before;
            setState(before);
          },
        },
      });
    },
    [commit, toast],
  );
  const dismissDetection = useCallback((key: string) => commit((s) => void s.dismissedDetections.push(key)), [commit]);
  /** Replace everything with a person's own fresh start (built by createFresh). */
  const startPersonal = useCallback(
    (fresh: State) => {
      // A brand-new account gets the short tour on its first Home.
      fresh.settings.tourPending = true;
      writeStash(null);
      setHasStash(false);
      ref.current = fresh;
      setState(fresh);
      setToasts([]);
      toast({ text: `Welcome, ${fresh.user.name}.`, tone: 'good' });
    },
    [toast],
  );
  const startDemo = useCallback(() => {
    // Someone's own data is never replaced by the demo: it is parked, as with Explore demo.
    if (ref.current.mode === 'personal') {
      writeStash(ref.current);
      setHasStash(true);
    }
    const demo = createSeed();
    demo.onboarding.done = true;
    ref.current = demo;
    setState(demo);
  }, []);
  /** Open the sample month. Anyone with their own data gets it parked, not replaced. */
  const exploreDemo = useCallback(() => {
    markDemo();
    const parked = ref.current.mode === 'personal';
    if (parked) {
      writeStash(ref.current);
      setHasStash(true);
    }
    const demo = createSeed();
    demo.onboarding.done = true;
    ref.current = demo;
    setState(demo);
    setToasts([]);
    toast({ text: parked ? "You're in the demo. Your own money is saved and waiting." : 'Demo data loaded. Try anything, nothing here is real.' });
  }, [toast]);
  /** Leave the demo and bring the person's own data back exactly as it was. */
  const backToMine = useCallback(() => {
    const mine = readStash();
    if (!mine) return;
    restoreStashBase();
    const next = refresh(mine);
    writeStash(null);
    setHasStash(false);
    ref.current = next;
    setState(next);
    setToasts([]);
    toast({ text: `Welcome back, ${next.user.name}. Your money is just as you left it.`, tone: 'good' });
  }, [toast]);
  const replayOnboarding = useCallback(() => commit((s) => void (s.onboarding.done = false)), [commit]);
  /** Wipe everything this device has stored and return to the welcome screen. */
  const eraseAll = useCallback((opts: { deleted?: boolean } = {}) => {
    // Friends stop seeing this person's splits: leave every shared channel (this device only if it's the last one syncing).
    // A deleted account tells friends so: they take this person off their friends, groups and bhisis.
    const mine = ref.current.mode === 'personal' ? ref.current : readStash();
    if (!loadSync() || opts.deleted) {
      for (const p of mine?.people ?? []) if (p.link) void leaveChannel(p.link, !!opts.deleted);
      for (const g of mine?.groups ?? []) if (g.shared) void leaveGroupChannel(g.shared, !!opts.deleted);
      for (const b of mine?.bhisis ?? []) if (b.share) void leaveBhisiForGood(b.share);
      if (mine?.user.door) void closeDoor(mine.user.door);
    }
    try {
      localStorage.removeItem('pulse-friends-v1');
    } catch {
      /* ignore */
    }
    writeStash(null);
    setHasStash(false);
    saveSync(null);
    setSync({ enabled: false, code: null, status: 'idle', lastSync: null });
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* storage unavailable */
    }
    const blank = createSeed();
    blank.onboarding.done = false;
    ref.current = blank;
    setState(blank);
    setToasts([]);
  }, []);
  const closeOnboarding = useCallback(() => commit((s) => void (s.onboarding.done = true)), [commit]);
  const resetDemo = useCallback(() => {
    if (ref.current.mode === 'personal') return; // only ever resets the demo
    const fresh = createSeed();
    fresh.onboarding.done = true;
    ref.current = fresh;
    setState(fresh);
    toast({ text: 'Demo data restored.' });
  }, [toast]);

  // ---------- earlier copies ----------
  /** Other copies of the person's data on this phone: parked for the demo, and the last synced one. */
  const localCopies = useCallback((): { label: string; state: State }[] => {
    const out: { label: string; state: State }[] = [];
    const parked = readStash();
    if (parked?.mode === 'personal') out.push({ label: 'Parked when the demo was opened', state: parked });
    const base = loadBase();
    if (base?.mode === 'personal') out.push({ label: 'Last synced on this phone', state: base });
    return out;
  }, []);
  /**
   * Bring back an earlier copy: everything in it is added back, minus any demo, and nothing that's
   * here now is removed. Returns how many entries came back.
   */
  const bringBack = useCallback(
    (copy: State): number => {
      const mine = ref.current.mode === 'personal' ? ref.current : readStash();
      if (!mine) return 0;
      const theirs = stripDemo({ ...copy, mode: 'personal' });
      const clean = looksMixed(mine) ? stripDemo(mine) : mine;
      const merged = merge3(null, clean, theirs, true);
      if (isDemoUser(merged.user) && !isDemoUser(theirs.user)) merged.user = structuredClone(theirs.user);
      const back = merged.transactions.length - clean.transactions.length;
      const next = refresh(merged);
      if (ref.current.mode !== 'personal') writeStash(next);
      else {
        ref.current = next;
        setState(next);
      }
      return back;
    },
    [],
  );

  /** Fix balances from an earlier copy (see balancesFromCopy), with Undo. Returns how many changed. */
  const balancesFrom = useCallback(
    (copy: State): number => {
      if (ref.current.mode !== 'personal') return 0;
      const rows = balancesFromCopy(ref.current, copy).filter((r) => Math.abs(r.next - r.now) >= 0.01);
      if (!rows.length) return 0;
      const shift = (dir: 1 | -1) => (s: State) => {
        for (const r of rows) {
          const rec = (s[r.kind] as { id: string; balance: number }[]).find((x) => x.id === r.id);
          if (rec) rec.balance = roundMoney(rec.balance + dir * (r.next - r.now));
        }
      };
      commit(shift(1));
      toast({ text: `${rows.length} ${rows.length === 1 ? 'balance' : 'balances'} fixed.`, tone: 'good', action: { label: 'Undo', run: () => commit(shift(-1)) } });
      return rows.length;
    },
    [commit, toast],
  );

  // ---------- backup ----------
  const exportBackup = useCallback(() => JSON.stringify({ app: 'pulse', version: 1, savedAt: new Date().toISOString(), state: ref.current }), []);
  /** The person's own data, even while they're looking at the demo. Null if they have none. */
  const personalState = useCallback((): State | null => (ref.current.mode === 'personal' ? ref.current : readStash()), []);
  /** Replace everything on this device with a restored or synced copy of the person's data. */
  const restoreState = useCallback(
    (st: State, message?: string) => {
      const next = refresh({ ...st, mode: 'personal', onboarding: { ...st.onboarding, done: true } });
      writeStash(null);
      setHasStash(false);
      ref.current = next;
      setState(next);
      if (message !== '') toast({ text: message ?? `Backup restored for ${next.user.name}.`, tone: 'good', emoji: '✅' });
    },
    [toast],
  );
  const importBackup = useCallback(
    (text: string): string | null => {
      try {
        const data = JSON.parse(text.trim());
        const st = data?.state ?? data;
        if (!isState(st)) return "That doesn't look like a PULSE backup. Paste the whole code you copied.";
        const next = refresh({ ...st, onboarding: { ...st.onboarding, done: true } });
        ref.current = next;
        setState(next);
        toast({ text: `Backup restored for ${next.user.name}.`, tone: 'good' });
        return null;
      } catch {
        return "That doesn't look like a PULSE backup. Paste the whole code you copied.";
      }
    },
    [toast],
  );

  // ---------- investments / SIPs ----------
  const saveInvestment = useCallback(
    (inv: Omit<Investment, 'id'> & { id?: string }, newAccountName?: string, openingValue?: number) => {
      let made: Transaction[] = [];
      const next = commit((s) => {
        const data = { ...inv };
        if (data.toAccount === '__new') {
          const acct: Account = { id: uid('acct'), name: newAccountName?.trim() || data.platform || 'Investments', institution: data.platform || 'Investments', type: 'investment', balance: openingValue ?? 0, spendable: false };
          s.accounts.push(acct);
          data.toAccount = acct.id;
        }
        if (data.id) Object.assign(s.investments.find((x) => x.id === data.id)!, data);
        else s.investments.push({ ...data, id: uid('inv') } as Investment);
        made = processDueInvestments(s);
      });
      haptic(12);
      if (!inv.id) burst({ kind: 'coins', power: 0.8 });
      const sts = safeToSpend(next);
      toast({
        text: made.length
          ? `${inv.name} saved and ${rupees(made.reduce((a, t) => a + t.amount, 0))} deducted today. ${spendLine(sts)}.`
          : inv.id
            ? `${inv.name} updated.`
            : `${inv.name} added. ${rupees(inv.amount)} will be deducted on ${fmtDate(inv.nextDate)}.`,
        tone: 'good',
      });
    },
    [commit, toast],
  );
  const setInvestmentStatus = useCallback(
    (id: string, status: Investment['status']) => {
      commit((s) => {
        const x = s.investments.find((y) => y.id === id);
        if (x) x.status = status;
      });
      toast({ text: status === 'active' ? 'Resumed.' : status === 'paused' ? 'Paused. Nothing will be deducted until you resume.' : 'Stopped.' });
    },
    [commit, toast],
  );
  const deleteInvestment = useCallback(
    (id: string) => {
      commit((s) => void (s.investments = s.investments.filter((x) => x.id !== id)));
      toast({ text: 'Removed. Past instalments stay in your history.' });
    },
    [commit, toast],
  );

  // ---------- insurance ----------
  const saveInsurance = useCallback(
    (p: Omit<Insurance, 'id' | 'since'> & { id?: string }) => {
      let made: Transaction[] = [];
      const next = commit((s) => {
        s.insurance = s.insurance ?? [];
        if (p.id) Object.assign(s.insurance.find((x) => x.id === p.id)!, p);
        else s.insurance.push({ ...p, id: uid('ins'), since: s.today } as Insurance);
        made = processDueInsurance(s);
      });
      haptic(12);
      const sts = safeToSpend(next);
      const kept = sts.setAsideItems.find((x) => x.policy.name === p.name)?.amount ?? 0;
      toast({
        text: made.length
          ? `${p.name} saved and ${rupees(made.reduce((a, t) => a + t.amount, 0))} recorded for today. ${spendLine(sts)}.`
          : p.id
            ? `${p.name} updated.`
            : kept > 0
              ? `${p.name} added. ${rupees(kept)} kept aside so far for ${fmtDate(p.nextDate)}.`
              : `${p.name} added. ${rupees(p.premium)} is due on ${fmtDate(p.nextDate)}.`,
        tone: 'good',
        emoji: p.id ? undefined : '🛡️',
      });
    },
    [commit, toast],
  );
  /** A premium paid by hand: record it and move the policy to its next due date. */
  const payInsurance = useCallback(
    (id: string, amount?: number) => {
      let name = '';
      const next = commit((s) => {
        const p = (s.insurance ?? []).find((x) => x.id === id);
        if (!p) return;
        name = p.name;
        const tx = premiumTx(s, p, s.today, 'Premium', amount && amount > 0 ? amount : p.premium);
        if (!s.transactions.some((t) => t.id === tx.id)) {
          s.transactions.unshift(tx);
          applyMoney(s, tx, 1);
        }
        let guard = 0;
        do p.nextDate = addMonths(p.nextDate, PREMIUM_MONTHS[p.cycle]);
        while (p.nextDate <= s.today && guard++ < 60);
      });
      if (!name) return;
      haptic(14);
      const p = (next.insurance ?? []).find((x) => x.id === id)!;
      toast({ text: `${name} premium recorded. Next one is due ${fmtDate(p.nextDate)}.`, tone: 'good', emoji: '🛡️' });
    },
    [commit, toast],
  );
  const deleteInsurance = useCallback(
    (id: string) => {
      const before = ref.current;
      const p = (before.insurance ?? []).find((x) => x.id === id);
      if (!p) return;
      commit((s) => void (s.insurance = (s.insurance ?? []).filter((x) => x.id !== id)));
      toast({
        text: `${p.name} removed. Past premiums stay in your history.`,
        action: {
          label: 'Undo',
          run: () => commit((s) => void (s.insurance = [...(s.insurance ?? []), p])),
        },
      });
    },
    [commit, toast],
  );

  // ---------- accounts, cards, debts ----------
  const saveAccount = useCallback(
    (a: Omit<Account, 'id'> & { id?: string }) => {
      commit((s) => {
        if (a.id) Object.assign(s.accounts.find((x) => x.id === a.id)!, a);
        else s.accounts.push({ ...a, id: uid('acct') } as Account);
      });
      toast({ text: a.id ? 'Account updated.' : `${a.name} added.` });
    },
    [commit, toast],
  );
  /** The cash account's id. Makes an empty one if the person removed theirs, so "paid in cash" always works. */
  const ensureCashAccount = useCallback(() => {
    const ex = ref.current.accounts.find((a) => a.type === 'cash');
    if (ex) return ex.id;
    const id = uid('acct');
    commit((s) => void s.accounts.push({ id, name: 'Cash', institution: 'Wallet', type: 'cash', balance: 0, spendable: true }));
    return id;
  }, [commit]);
  const deleteAccount = useCallback(
    (id: string) => {
      commit((s) => void (s.accounts = s.accounts.filter((x) => x.id !== id)));
      toast({ text: 'Account removed.' });
    },
    [commit, toast],
  );
  const saveCard = useCallback(
    (c: Omit<CreditCard, 'id'> & { id?: string }) => {
      commit((s) => {
        if (c.id) Object.assign(s.cards.find((x) => x.id === c.id)!, c);
        else s.cards.push({ ...c, id: uid('card') } as CreditCard);
      });
      toast({ text: c.id ? 'Card updated.' : `${c.name} card added.` });
    },
    [commit, toast],
  );
  const deleteCard = useCallback((id: string) => commit((s) => void (s.cards = s.cards.filter((x) => x.id !== id))), [commit]);
  const saveDebt = useCallback(
    (d: Omit<Debt, 'id'> & { id?: string }) => {
      let made: Transaction[] = [];
      let saved: Debt | undefined;
      const next = commit((s) => {
        const old = d.id ? s.debts.find((x) => x.id === d.id) : undefined;
        // A new loan, or a changed due day, starts from the next time that day comes round.
        const nextDate = old && old.dueDay === d.dueDay && old.nextDate ? old.nextDate : nextDayOfMonth(s.today, d.dueDay);
        if (old) Object.assign(old, d, { nextDate });
        else s.debts.push({ ...d, nextDate, id: uid('debt') } as Debt);
        saved = old ?? s.debts[s.debts.length - 1];
        made = personal(s) ? processDueDebts(s) : [];
      });
      const emi = made.find((t) => t.debtId === saved?.id);
      toast({
        text: emi
          ? `${d.name} saved. Today's EMI of ${rupees(emi.amount)} is recorded. ${spendLine(safeToSpend(next))}.`
          : d.id
            ? 'Loan updated.'
            : saved?.autoDebit === false
              ? `${d.name} added. Mark each EMI paid on its date.`
              : `${d.name} added. The EMI will be recorded on ${fmtDate(saved?.nextDate ?? next.today)}.`,
      });
    },
    [commit, toast],
  );
  /** "Mark as paid" for a loan that isn't on auto-debit: record this EMI now. */
  const payDebt = useCallback(
    (id: string) => {
      let tx: Transaction | null = null;
      let left = 0;
      const next = commit((s) => {
        const d = s.debts.find((x) => x.id === id);
        if (!d || d.remaining <= 0) return;
        if (!d.nextDate) d.nextDate = nextDayOfMonth(s.today, d.dueDay);
        tx = payEmi(s, d, s.today, 'Marked as paid');
        left = d.remaining;
      });
      haptic(12);
      const paid = tx as Transaction | null;
      if (!paid) return void toast({ text: 'That EMI was already recorded.' });
      if (left <= 0) {
        burst({ kind: 'confetti', power: 1.8 });
        stamp('Debt-free!', 'Loan closed');
      }
      toast({ text: left <= 0 ? `${paid.merchant} recorded. This loan is paid off!` : `${paid.merchant} recorded. ${rupees(left)} left on the loan. ${spendLine(safeToSpend(next))}.`, tone: 'good', emoji: left <= 0 ? '🎉' : undefined });
    },
    [commit, toast],
  );
  /** "Paid early / extra" on a loan. Returns a problem to show, or null when it's recorded. */
  const payDebtEarly = useCallback(
    (id: string, mode: EarlyMode, amount?: number): string | null => {
      let r: ReturnType<typeof payDebtEarlyState> = { left: 0 };
      const next = commit((s) => {
        r = payDebtEarlyState(s, id, mode, amount);
      });
      if (r.error) return r.error;
      haptic(12);
      if (r.left <= 0) {
        burst({ kind: 'confetti', power: 1.8 });
        stamp('Debt-free!', 'Loan closed');
        toast({ text: 'Loan closed. You’re debt-free on this one!', tone: 'good', emoji: '🎉' });
      } else if (mode === 'extra') {
        toast({ text: `Extra ${rupees(r.tx!.amount)} recorded. ${rupees(r.left)} left on the loan.`, tone: 'good' });
      } else {
        toast({ text: `This month’s EMI recorded early. ${rupees(r.left)} left. ${spendLine(safeToSpend(next))}.`, tone: 'good' });
      }
      return null;
    },
    [commit, toast],
  );
  const deleteDebt = useCallback((id: string) => commit((s) => void (s.debts = s.debts.filter((x) => x.id !== id))), [commit]);

  // ---------- paydays ----------
  /** The salary landed: record it (optionally with a different amount), and maybe auto-add from now on. */
  const confirmPayday = useCallback(
    (incomeId: string, date: string, amount?: number, auto?: boolean) => {
      const i = ref.current.incomes.find((x) => x.id === incomeId);
      if (!i) return;
      if (auto) commit((s) => void (s.incomes.find((x) => x.id === incomeId)!.autoCredit = true));
      addTransaction({ merchant: i.kind === 'salary' && !/^salary$/i.test(i.name.trim()) ? `Salary · ${i.name}` : i.name, amount: amount && amount > 0 ? amount : i.expected, type: 'income', category: incomeCategory(i.kind), date, account: defaultAccount(ref.current), recurring: true, incomeId: i.id });
    },
    [commit, addTransaction],
  );
  /** "Not yet": stop asking about this payday. */
  const skipPayday = useCallback(
    (incomeId: string, date: string) => {
      commit((s) => void s.dismissedDetections.push(`payday:${incomeId}:${date}`));
      toast({ text: "Okay. Add it with + whenever it lands, and it'll count from then." });
    },
    [commit, toast],
  );

  /** The short tour: finished or skipped (not shown again), or asked for again from You. */
  const endTour = useCallback(() => commit((s) => void (s.settings.tourPending = false)), [commit]);
  const replayTour = useCallback(() => commit((s) => void (s.settings.tourPending = true)), [commit]);

  /** Tap the streak to check in for today: it keeps the streak going, like logging something. */
  const checkIn = useCallback((): boolean => {
    const s0 = ref.current;
    if ((s0.checkIns ?? []).includes(s0.today)) return false;
    commit((s) => void (s.checkIns = [...(s.checkIns ?? []), s.today]));
    return true;
  }, [commit]);

  // ---------- sync across devices ----------
  const [sync, setSync] = useState<SyncStatus>(() => {
    const cfg = loadSync();
    return { enabled: !!cfg, code: cfg?.code ?? null, status: 'idle', lastSync: cfg?.lastSync ?? null };
  });
  const busy = useRef(false);
  const again = useRef(false);
  /** Put merged data on screen without losing anything the person typed while we were online. */
  const applyMerged = useCallback((captured: State, merged: State) => {
    const now = ref.current;
    // Opened the demo while this sync was on its way: the result belongs to their own data (parked),
    // never to the demo. Leave both alone; the next sync, back in their own data, merges it properly.
    if (now.mode !== 'personal') return null;
    const next = now === captured ? merged : merge3(captured, now, merged, true);
    if (sameData(next, now)) return now;
    const fresh = refresh(next);
    ref.current = fresh;
    setState(fresh);
    return fresh;
  }, []);
  const syncNow = useCallback(async () => {
    const cfg = loadSync();
    if (!cfg || ref.current.mode !== 'personal') return;
    if (busy.current) return void (again.current = true);
    busy.current = true;
    setSync((x) => ({ ...x, status: 'syncing' }));
    try {
      for (let round = 0; round < 5; round++) {
        let local = ref.current;
        if (local.mode !== 'personal') break;
        let base = loadBase();
        // The wall: the demo never goes up to the account. If it got into this data somehow, it comes
        // out first, and this round merges without deleting anything (the copies only add).
        if (looksMixed(local)) {
          const fixed = cleanDemoMix(local, [readStash(), base], loadSession()?.account.name)!;
          demoMixFixed = { restored: false };
          ref.current = fixed;
          setState(fixed);
          local = fixed;
          base = null;
        }
        if (!sameData(local, base)) {
          // This device has changes: try to save them on top of the version it last saw.
          const res = await push(cfg.code, local, cfg.rev);
          if (res.ok) {
            cfg.rev = res.rev;
            saveBase(local);
            break;
          }
          if (ref.current.mode !== 'personal') break; // went into the demo meanwhile
          if (!res.state) {
            cfg.rev = 0; // the online copy was removed; start it again from this device
            continue;
          }
          // The account's copy has the demo in it (from another device): never take its deletions,
          // only add what's in it, without the demo. This device's own data heals the account.
          const bad = looksMixed(res.state);
          const theirs = bad ? stripDemo(res.state) : res.state;
          const merged = merge3(bad ? null : base, local, theirs, true);
          if (!applyMerged(local, merged)) break;
          saveBase(theirs);
          cfg.rev = res.rev;
          continue; // push the merged result
        }
        const remote = await pull(cfg.code);
        if (ref.current.mode !== 'personal') break; // went into the demo meanwhile
        if (!remote) {
          if (cfg.rev === 0) break;
          cfg.rev = 0;
          saveBase({ ...local, transactions: [] }); // forces a fresh upload next round
          continue;
        }
        if (remote.rev === cfg.rev && !looksMixed(remote.state)) break;
        const bad = looksMixed(remote.state);
        const theirs = bad ? stripDemo(remote.state) : remote.state;
        const merged = merge3(bad ? null : base, local, theirs, false);
        if (!applyMerged(local, merged)) break;
        // A copy with the demo in it is never the base: the next round uploads the clean one.
        saveBase(bad ? remote.state : theirs);
        cfg.rev = remote.rev;
        if (!bad && sameData(merged, remote.state)) break;
      }
      cfg.lastSync = new Date().toISOString();
      saveSync(cfg);
      setSync({ enabled: true, code: cfg.code, status: 'synced', lastSync: cfg.lastSync });
    } catch (e) {
      saveSync(cfg);
      const status: SyncStatus['status'] = e instanceof SyncUnavailable ? (e.message === 'offline' ? 'offline' : 'no-server') : 'error';
      setSync((x) => ({ ...x, status }));
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        window.setTimeout(() => void syncNow(), 400);
      }
    }
  }, [applyMerged]);

  /** Start syncing from this device: makes a new code and uploads the data, encrypted. */
  const enableSync = useCallback(async (): Promise<string | null> => {
    const mine = personalState();
    if (!mine) return null;
    track('sync');
    const code = newSyncCode();
    saveSync({ code, rev: 0 });
    try {
      localStorage.removeItem('pulse-sync-base-v1');
    } catch {
      /* ignore */
    }
    setSync({ enabled: true, code, status: 'syncing', lastSync: null });
    await syncNow();
    return code;
  }, [personalState, syncNow]);

  /** Link this device to data already syncing elsewhere. Returns an error message, or null. */
  const joinSync = useCallback(
    async (input: string): Promise<string | null> => {
      track('sync');
      const code = normalizeCode(input);
      if (!code) return 'That code doesn\'t look right. It has 16 letters and numbers after PULSE-.';
      let remote: Awaited<ReturnType<typeof pull>>;
      try {
        remote = await pull(code);
      } catch (e) {
        if (e instanceof SyncUnavailable) return e.message === 'offline' ? "You're offline. Connect to the internet and try again." : "Sync isn't switched on for this website yet.";
        return "Couldn't open the data for that code. Check the code and try again.";
      }
      if (!remote) return 'No data found for that code. Check it, or turn on sync on your other device first.';
      const mine = personalState();
      const hasMine = !!mine && (mine.transactions.length > 0 || mine.plans.length > 0);
      const merged = hasMine ? merge3(null, mine!, remote.state, false) : remote.state;
      restoreState(merged, hasMine ? 'Linked. Your data from both devices is now combined.' : `Linked. Welcome back, ${merged.user.name}.`);
      saveSync({ code, rev: remote.rev, lastSync: new Date().toISOString() });
      saveBase(remote.state);
      setSync({ enabled: true, code, status: 'synced', lastSync: new Date().toISOString() });
      window.setTimeout(() => void syncNow(), 300);
      return null;
    },
    [personalState, restoreState, syncNow],
  );

  /**
   * The person signed in: their data lives under their account's sync code from now on.
   *   'restored' this device had nothing, and their saved data has been brought down
   *   'new'      this device had nothing and neither did the account: setup comes next
   *   'kept'     this device had data: it is saved to the account (and combined with what was there)
   *   'offline'  the saved data couldn't be reached
   */
  const attachAccount = useCallback(
    async (code: string): Promise<'restored' | 'new' | 'kept' | 'offline'> => {
      const clearBase = () => {
        try {
          localStorage.removeItem('pulse-sync-base-v1');
        } catch {
          /* ignore */
        }
      };
      const mine = personalState();
      if (!mine) {
        let remote: Awaited<ReturnType<typeof pull>>;
        try {
          remote = await pull(code);
        } catch {
          return 'offline';
        }
        const at = new Date().toISOString();
        if (remote) {
          restoreState(remote.state, `Welcome back, ${remote.state.user.name}. Your money is right here.`);
          saveSync({ code, rev: remote.rev, lastSync: at });
          saveBase(remote.state);
          setSync({ enabled: true, code, status: 'synced', lastSync: at });
          return 'restored';
        }
        saveSync({ code, rev: 0 });
        clearBase();
        setSync({ enabled: true, code, status: 'idle', lastSync: null });
        return 'new';
      }
      if (loadSync()?.code !== code) {
        saveSync({ code, rev: 0 });
        clearBase();
      }
      setSync({ enabled: true, code, status: 'syncing', lastSync: null });
      await syncNow();
      return 'kept';
    },
    [personalState, restoreState, syncNow],
  );

  const disableSync = useCallback(async (removeOnline: boolean): Promise<string | null> => {
    const cfg = loadSync();
    if (cfg && removeOnline) {
      try {
        await removeRemote(cfg.code);
      } catch {
        return "Couldn't reach the sync server to delete the online copy. Try again when you're online.";
      }
    }
    saveSync(null);
    setSync({ enabled: false, code: null, status: 'idle', lastSync: null });
    return null;
  }, []);

  // Sync a moment after every change, when coming back to the app, when back online, and every 30s.
  useEffect(() => {
    if (!sync.enabled || state.mode !== 'personal') return;
    const t = window.setTimeout(() => void syncNow(), 1500);
    return () => window.clearTimeout(t);
  }, [state, sync.enabled, syncNow]);
  useEffect(() => {
    if (!sync.enabled) return;
    const kick = () => document.visibilityState === 'visible' && void syncNow();
    const iv = window.setInterval(kick, 30_000);
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('online', kick);
    window.addEventListener('focus', kick);
    return () => {
      window.clearInterval(iv);
      document.removeEventListener('visibilitychange', kick);
      window.removeEventListener('online', kick);
      window.removeEventListener('focus', kick);
    };
  }, [sync.enabled, syncNow]);

  return {
    state,
    toasts,
    toast,
    dismissToast,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    savePlan,
    deletePlan,
    contribute,
    saveBudget,
    deleteBudget,
    saveSubscription,
    setSubStatus,
    deleteSubscription,
    addPerson,
    withdrawFromPlan,
    createBhisi,
    toggleBhisiPaid,
    drawBhisi,
    drawBhisiShared,
    applyBhisiView,
    bhisiGone,
    bhisiNews,
    markRoundSeen,
    joinBhisi,
    deleteBhisi,
    markPotSent,
    startGullak,
    markTried,
    dropCoin,
    breakGullak,
    saveGuess,
    setPlanAutoSave,
    setPersonUpi,
    linkPerson,
    applyFriendBox,
    markFriendJoined,
    unlinkPerson,
    ensureDoor,
    resetDoor,
    friendKnocked,
    mergePeople,
    shareGroup,
    joinGroup,
    applyGroupView,
    unshareGroup,
    deleteGroup,
    setGroupClosed,
    renameGroup,
    addGroupMember,
    bankSettlement,
    addGroup,
    addSplit,
    recordSettlement,
    updateSettings,
    updateUser,
    saveCategory,
    deleteCategory,
    saveIncome,
    deleteIncome,
    dismissDetection,
    startPersonal,
    startDemo,
    exploreDemo,
    backToMine,
    hasStash,
    replayOnboarding,
    closeOnboarding,
    resetDemo,
    eraseAll,
    exportBackup,
    importBackup,
    personalState,
    restoreState,
    localCopies,
    bringBack,
    balancesFrom,
    confirmPayday,
    skipPayday,
    checkIn,
    endTour,
    replayTour,
    sync,
    syncNow,
    enableSync,
    joinSync,
    attachAccount,
    disableSync,
    saveAccount,
    ensureCashAccount,
    deleteAccount,
    saveInvestment,
    saveInsurance,
    payInsurance,
    deleteInsurance,
    deleteSplit,
    editSplit,
    peopleUpdate,
    answerNameAsk,
    sendInvites,
    answerInvite,
    setInvestmentStatus,
    deleteInvestment,
    saveCard,
    deleteCard,
    saveDebt,
    payDebt,
    payDebtEarly,
    paySubscription,
    deleteDebt,
  };
}

export type Store = ReturnType<typeof useStoreImpl>;
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const store = useStoreImpl();
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

/** Memoised selector over state. */
export function useSel<T>(fn: (s: State) => T): T {
  const { state } = useStore();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => fn(state), [state]);
}

// ---------- Loans: paid early or extra (the "Paid early / extra" sheet) ----------
export type EarlyMode = 'emi' | 'extra' | 'close';

/**
 * Pay a loan outside its normal EMI:
 *   'emi'   this month's EMI, paid before its date. Recorded today; the loan moves on to next
 *           month's date, so the auto-debit on the old date doesn't record it again.
 *   'extra' a part-prepayment: all of it comes off the loan. The EMI and its date stay the same.
 *   'close' paying the loan off in one go. Everything left comes off; anything paid above that
 *           (a closing charge) is spent but not owed. No EMIs after this.
 */
export function payDebtEarlyState(s: State, id: string, mode: EarlyMode, amount?: number): { tx?: Transaction; left: number; error?: string } {
  const d = (s.debts ?? []).find((x) => x.id === id);
  if (!d) return { left: 0, error: 'That loan isn’t here any more.' };
  if (d.remaining <= 0) return { left: 0, error: 'This loan is already paid off.' };
  if (!d.nextDate) d.nextDate = nextDayOfMonth(s.today, d.dueDay);
  if (mode === 'emi') {
    const tx = payEmi(s, d, s.today, 'Paid early');
    return tx ? { tx, left: d.remaining } : { left: d.remaining, error: 'That EMI was already recorded.' };
  }
  const amt = roundMoney(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0) return { left: d.remaining, error: 'Enter how much you paid.' };
  if (mode === 'extra' && amt > d.remaining) return { left: d.remaining, error: `That’s more than the ${rupees(d.remaining)} left. Choose “Closed the loan” instead.` };
  if (mode === 'close' && amt < d.remaining) return { left: d.remaining, error: `That’s less than the ${rupees(d.remaining)} left. Choose “Paid extra” for a part payment.` };
  const principal = mode === 'extra' ? amt : d.remaining;
  const account = d.account && (s.accounts.some((a) => a.id === d.account) || s.cards.some((c) => c.id === d.account)) ? d.account : defaultAccount(s);
  const charge = roundMoney(amt - principal);
  const tx: Transaction = {
    id: uid('t'),
    merchant: mode === 'extra' ? `${d.name} · extra payment` : `${d.name} · closed early`,
    amount: amt,
    type: 'expense',
    category: 'bills',
    date: s.today,
    account,
    recurring: false,
    status: 'completed',
    debtId: d.id,
    principal,
    notes: mode === 'extra' ? 'Extra payment · all of it off the loan' : charge > 0 ? `Loan closed early · ${rupees(charge)} closing charge` : 'Loan closed early',
  };
  s.transactions.unshift(tx);
  applyMoney(s, tx, 1);
  return { tx, left: d.remaining };
}
