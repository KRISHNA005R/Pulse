// PULSE data model. Everything is plain serialisable data so a real API can
// replace the mock seed later without touching components.

export type ISODate = string; // 'YYYY-MM-DD'
export type ID = string;

export type CategoryId =
  | 'food'
  | 'transport'
  | 'shopping'
  | 'bills'
  | 'entertainment'
  | 'health'
  | 'travel'
  | 'subscriptions'
  | 'education'
  | 'other'
  | 'salary'
  | 'freelance'
  | 'income-other'
  | 'transfer'
  | (string & {});

export interface Category {
  id: CategoryId;
  name: string;
  icon: string; // lucide icon key, see components/ui/Icon.tsx
  emoji?: string;
  kind: 'expense' | 'income' | 'transfer';
  custom?: boolean;
}

export interface User {
  name: string;
  fullName: string;
  handle: string;
  /** A random id other people's apps know this person by, so the same friend isn't listed twice. Never shown. */
  uid?: string;
  /** This person's own PULSE link: one link for everybody (lib/friends.ts). */
  door?: Door;
  /** Their PULSE account id and @username (from the server, once signed in). */
  acct?: string;
  username?: string;
  /** Key pair for locking channels with friends made by request (lib/people.ts). Kept in their synced data. */
  keys?: { pub: string; priv: JsonWebKey };
  /** Profile photo: a small square JPEG kept as a data URL (lib/photo.ts). */
  photo?: string;
  /** A much smaller copy of the photo: the one connected friends and group members see. */
  face?: string;
  /** When the photo is a GIF: its id on PULSE's server (lib/photo.ts). `photo` and `face` are then its first frame. */
  gif?: string;
  /** My UPI ID, so connected friends can pay me in one tap (lib/upi.ts). */
  upi?: string;
}

/** A personal link. The key only ever travels inside the link itself. */
export interface Door {
  id: string;
  key: string;
  /** The owner's secret for reading who opened the link. */
  token: string;
}

export type AccountType = 'bank' | 'cash' | 'wallet' | 'savings' | 'investment';

export interface Account {
  id: ID;
  name: string;
  institution: string;
  type: AccountType;
  balance: number;
  /** Counts toward "Available now" in safe-to-spend. */
  spendable: boolean;
}

export type TxType = 'expense' | 'income' | 'transfer';

export interface Transaction {
  id: ID;
  merchant: string;
  amount: number; // always positive
  type: TxType;
  category: CategoryId;
  date: ISODate;
  account: ID; // account or credit card id
  plan?: ID;
  people?: ID[];
  notes?: string;
  recurring: boolean;
  status: 'completed' | 'pending';
  splitId?: ID;
  /** Transfers only: money leaving ('out') or arriving ('in') in `account`. */
  direction?: 'in' | 'out';
  /** For transfers into a plan pot ('pot:<planId>') or another account. */
  toAccount?: ID;
  /** Set when this transfer is an instalment of a SIP / recurring investment. */
  investmentId?: ID;
  /** Premium payment for this insurance policy. */
  insuranceId?: ID;
  /** Set when this is a payday from one of the person's income sources. */
  incomeId?: ID;
  /**
   * Money in that is your own money coming back (a friend's share of a bill, a refund, cashback).
   * Not income: it comes off your spending in `category`, which is then a spending category.
   */
  back?: boolean;
  /** A loan EMI: the loan it pays, and how much of it came off the loan itself (the rest is interest). */
  debtId?: ID;
  principal?: number;
  /** A bill or subscription recorded on its due date. */
  subscriptionId?: ID;
}

export type BudgetPeriod = 'monthly' | 'weekly' | 'custom';

export interface Budget {
  id: ID;
  category: CategoryId;
  amount: number;
  period: BudgetPeriod;
  start?: ISODate;
  end?: ISODate;
}

export type PlanStatus = 'active' | 'paused' | 'done';

export interface Plan {
  id: ID;
  name: string;
  icon: string; // emoji chosen by the user
  kind: 'plan' | 'goal';
  target: number;
  saved: number;
  startDate: ISODate;
  targetDate: ISODate;
  status: PlanStatus;
  categories: CategoryId[];
  /** Planned contribution still to move before next payday (reserved in safe-to-spend). */
  cycleReserve: number;
  /** A gullak challenge: a coin a day, the plan fills like a clay piggy bank (lib/fun.ts). */
  gullak?: Gullak;
  /** Kept aside every payday: cycleReserve refills to this when a new pay cycle starts. */
  reserveEvery?: number;
  /** The payday the current cycleReserve is counting towards (so it refills once per cycle). */
  reserveFor?: ISODate;
  groupId?: ID;
  contributions: { date: ISODate; amount: number }[];
}

export type InvestmentKind = 'sip' | 'rd' | 'fd' | 'ppf' | 'nps' | 'gold' | 'other';

/** An investment: a mutual fund SIP, RD, PPF, NPS or gold that repeats, or a one-time fixed deposit (FD). */
export interface Investment {
  id: ID;
  name: string;
  platform: string;
  kind: InvestmentKind;
  amount: number;
  cycle: 'monthly' | 'quarterly' | 'yearly';
  nextDate: ISODate;
  status: 'active' | 'paused' | 'stopped';
  fromAccount: ID;
  toAccount: ID; // an investment account
  startDate: ISODate;
  /** Assumed yearly return used only for projections. */
  expectedReturn: number;
  /** Record the deduction automatically on the debit date. */
  autoDeduct: boolean;
  /** Fund category for mutual fund SIPs (large cap, flexi cap…), used for return presets. */
  fundType?: FundType;
  /** Yearly step-up: the instalment rises by this % on every anniversary of startDate. */
  stepUp?: number;
  /** When the last step-up was applied (defaults to startDate). */
  lastStepUp?: ISODate;
  /** Money put in before the person started using PULSE (older instalments). */
  priorInvested?: number;
  /** RD and FD: how long it runs, in months, from startDate. */
  tenureMonths?: number;
}

export type InsuranceKind = 'health' | 'life' | 'vehicle' | 'travel' | 'other';
export type PremiumCycle = 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';

/** An insurance policy the person pays a premium for. A tracker only: PULSE never recommends policies. */
export interface Insurance {
  id: ID;
  name: string;
  kind: InsuranceKind;
  premium: number;
  cycle: PremiumCycle;
  nextDate: ISODate;
  /** Account the premium is paid from. */
  account: ID;
  /** Record the premium automatically on the due date (like a SIP). */
  autoDebit: boolean;
  /** For quarterly / half-yearly / yearly premiums: keep a share aside every month so the due date isn't a shock. */
  spread: boolean;
  /** When the policy was added to PULSE. The first keep-aside period starts here. */
  since: ISODate;
  /** Sum insured (optional). */
  cover?: number;
  /** Who it covers, e.g. "Me", "Parents" (optional). */
  covers?: string;
  notes?: string;
}

export type FundType = 'large' | 'index' | 'flexi' | 'hybrid' | 'mid' | 'small' | 'elss' | 'debt';

export type SubStatus = 'active' | 'paused' | 'cancelled' | 'unknown';

export interface Subscription {
  id: ID;
  name: string;
  amount: number;
  cycle: 'monthly' | 'yearly' | 'weekly';
  nextDate: ISODate;
  category: CategoryId;
  status: SubStatus;
  kind: 'subscription' | 'bill';
  account: ID;
  /** Record the payment on its date and take it from `account`. On unless switched off. */
  autoDebit?: boolean;
}

export type IncomeKind = 'salary' | 'freelance' | 'part-time' | 'business' | 'allowance' | 'other';

export interface IncomeSource {
  id: ID;
  name: string;
  kind: IncomeKind;
  expected: number; // per month (average for irregular)
  cycle: 'monthly' | 'irregular';
  nextDate?: ISODate;
  /** Record it as money in automatically on each payday, instead of asking. */
  autoCredit?: boolean;
  /** The payday the month runs on. Safe-to-spend always lasts until this one. */
  main?: boolean;
}

export interface Person {
  id: ID;
  name: string;
  short: string;
  hue: number;
  /** Set when this friend is connected on PULSE: the two apps share their splits with each other. */
  link?: FriendLink;
  /** Their PULSE id (User.uid), once known from a link or a shared group. */
  uid?: string;
  /** Their PULSE account (server-checked), when they're a friend made with a request. */
  acct?: string;
  /** Their @username on PULSE. */
  username?: string;
  /** Their profile photo (the small copy), when they are on PULSE and have added one. */
  photo?: string;
  /** When their photo is a GIF: its id on PULSE's server. `photo` is then its first frame. */
  gif?: string;
  /** Their UPI ID, for Pay in Settle up. Shared by them on PULSE, or typed here. */
  upi?: string;
  /** `upi` was typed on this phone (not shared by them), so their PULSE doesn't remove it. */
  upiTyped?: boolean;
}

/** The private channel shared with one friend. The key only ever travels inside the invite link. */
export interface FriendLink {
  chan: string;
  key: string;
  /** This side's secret for writing to the channel. */
  token: string;
  /** 'invited' until the friend opens the invite. */
  status: 'invited' | 'linked';
  since: ISODate;
  /** What the friend calls themselves in their PULSE. */
  theirName?: string;
  /** Started by opening the friend's personal link (its id): connected once their phone picks it up. */
  door?: string;
  /** Made from a friend request: both phones worked out this channel from their keys. */
  via?: 'acct';
  /** Which side opens the channel: 'a' creates it, 'b' joins it. */
  role?: 'a' | 'b';
  /** Their public key's fingerprint this channel was made with (a new key means a new channel). */
  peer?: string;
}

/** A group that several people keep together, each in their own PULSE (lib/friends.ts). */
export interface GroupShare {
  gid: string;
  /** Seals what members publish. Only ever travels inside the group's link. */
  key: string;
  /** Who I am in this group, and my secret for publishing as that member. */
  mid: string;
  token: string;
  /** I made the group: I can stop new people joining and take a member out. */
  owner?: boolean;
  /** Nobody new can join with the link. */
  closed?: boolean;
  /**
   * How the names inside members' boxes map to people here. A key is either a member id (someone who
   * joined) or "<member id>.<their person id>" (a name a member typed by hand).
   */
  refs: Record<string, ID>;
  /** Members who have joined and not left, apart from me. */
  on: string[];
  /** A name someone else typed by hand that turned out to be me. */
  claim?: string;
  /** Other members say a name they typed is me: asked here, never assumed. [their typed name's id, the name, who says so]. */
  asks?: { ghost: string; name: string; by: string }[];
  /** Names I said aren't me. */
  notMe?: string[];
  since: ISODate;
}

export interface Group {
  id: ID;
  name: string;
  emoji: string;
  members: ID[]; // includes 'me'
  plan?: ID;
  createdAt: ISODate;
  /** Set when the group is shared with a link. */
  shared?: GroupShare;
}

export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares';

export interface SplitExpense {
  id: ID;
  group?: ID;
  description: string;
  amount: number;
  paidBy: ID; // 'me' or person id
  date: ISODate;
  mode: SplitMode;
  /** Resolved rupee share per participant (including 'me' if involved). */
  shares: { person: ID; amount: number }[];
  category: CategoryId;
  plan?: ID;
  transactionId?: ID;
  /** Recorded by a connected friend or a group member in their PULSE (the channel or group it came through). Only they can change it. */
  remote?: string;
}

export interface Settlement {
  id: ID;
  group?: ID;
  from: ID;
  to: ID;
  amount: number;
  date: ISODate;
  /** Recorded by a connected friend in their PULSE. */
  remote?: string;
  /** A friend's settle-up has been added to (or taken from) one of this person's accounts. */
  banked?: boolean;
}

export interface Debt {
  id: ID;
  name: string;
  lender: string;
  kind: 'credit-card' | 'personal-loan' | 'student-loan' | 'other';
  remaining: number;
  minPayment: number;
  dueDay: number;
  rate: number; // annual %
  /** Account the EMI is paid from (the main account when missing). */
  account?: ID;
  /** Record the EMI on its date: take it from the account and reduce what's left. On unless switched off. */
  autoDebit?: boolean;
  /** The next EMI date. Loans from before this existed get one the first time the app opens. */
  nextDate?: ISODate;
}

export interface CreditCard {
  id: ID;
  name: string;
  issuer: string;
  last4: string;
  limit: number;
  balance: number;
  statementDay: number;
  dueDate: ISODate;
  minDue: number;
  status: 'paid' | 'due' | 'not-generated';
}

export interface Insight {
  id: string;
  text: string;
  tone: 'good' | 'neutral' | 'heads-up';
  priority: number;
  /** Needs attention now (a budget gone over, a payment due today or tomorrow): shown before the daily turn. */
  urgent?: boolean;
  detail: InsightDetail;
}

export type InsightDetail =
  | { kind: 'bars'; title: string; rows: { label: string; value: number; highlight?: boolean }[]; note?: string }
  | { kind: 'list'; title: string; rows: { label: string; value: string; sub?: string }[]; note?: string };

export interface Settings {
  buffer: number;
  /** The short tour of the app is waiting to be shown (set for new accounts, or from "Show the tour again"). */
  tourPending?: boolean;
  theme: 'system' | 'light' | 'dark';
  /** Currency the person tracks in (amounts are not converted). See lib/currency.ts. */
  currency: import('./lib/currency').CurrencyCode;
  notifications: { bills: boolean; moments: boolean; weekly: boolean; splits: boolean };
  hideBalances: boolean;
  appLock: boolean;
  /** The "explore the demo" banner on Home was dismissed. */
  hideDemoPrompt?: boolean;
  /** The "how's PULSE so far?" card was answered or dismissed. */
  feedbackAsked?: boolean;
  /** Sounds when logging (lib/sfx.ts). Undefined = not chosen yet. */
  sounds?: boolean;
  /** The one-time "Want sounds?" question was shown. */
  soundsAsked?: boolean;
  /** Things the person said during setup they don't have, e.g. 'bills' (lib/setup.ts). */
  setupSkipped?: string[];
  /** The "New in PULSE" card on Home was closed. */
  newStuffSeen?: boolean;
  /** New features already tried (the card hides once they all are). */
  newTried?: string[];
  /** "Survived payday" card closed for this payday. */
  paydaySeen?: string;
  /** PULSE Rewind offer dismissed: 'YYYY-MM' (last month's, shown in the first week) or 'YYYY-MM:soon' (month-end). */
  rewindSeen?: string;
  /** The year whose PULSE Wrapped was watched or dismissed ("2026"). */
  wrappedSeen?: string;
  /** Which reminders this person wants. Whether a device actually gets them is per device (lib/reminders.ts). */
  reminders?: ReminderPrefs;
}

export interface ReminderPrefs {
  /** A nudge to log the day's spends, at `dailyAt` (HH:MM, the person's local time). */
  daily: boolean;
  dailyAt: string;
  payday: boolean;
  /** Bills, subscriptions, card bills, EMIs and SIPs due tomorrow. */
  bills: boolean;
  streak: boolean;
  weekly: boolean;
  /** Put names and amounts in the reminder text. Off keeps the text generic. */
  details: boolean;
  /** The daily message: one short note each morning, the same for everyone (a festival wish, a money line, what's new). */
  message: boolean;
}

export interface Onboarding {
  done: boolean;
  reasons: string[];
  payType: string;
  income: number;
  priorities: string[];
}

export interface State {
  /** 'demo' uses the fixed sample month; 'personal' is the user's own money and follows the real date. */
  mode: 'demo' | 'personal';
  today: ISODate;
  user: User;
  accounts: Account[];
  cards: CreditCard[];
  debts: Debt[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  plans: Plan[];
  subscriptions: Subscription[];
  investments: Investment[];
  /** Insurance policies. Missing on saves from before this existed. */
  insurance?: Insurance[];
  incomes: IncomeSource[];
  people: Person[];
  groups: Group[];
  splits: SplitExpense[];
  settlements: Settlement[];
  settings: Settings;
  netWorthHistory: { month: string; value: number }[];
  onboarding: Onboarding;
  dismissedDetections: string[];
  /** Days the person tapped the streak to check in. They keep the streak going like a logged spend. */
  checkIns?: ISODate[];
  /** Bhisi (rotating group savings with a lucky draw). Missing until the first one. */
  bhisis?: Bhisi[];
  /** Invites to a group or a bhisi sent to friends, carried over the two-person channel. */
  invitesOut?: InviteOut[];
  /** Invites friends sent me. */
  invites?: InviteIn[];
  /** Money left just before each main payday ("survived payday"). */
  paydays?: { date: ISODate; left: number }[];
  /** "Guess the bill" answers, one per week. */
  guesses?: { week: ISODate; cat: string; guess: number; actual: number }[];
}

/** An invite to a group (g) or a bhisi (b). `h` is the link's #part, the same as the invite link. */
export interface InviteOut {
  id: string;
  to: string;
  k: 'g' | 'b';
  h: string;
  name: string;
  at: string;
}
export interface InviteIn {
  id: string;
  from: string;
  k: 'g' | 'b';
  h: string;
  name: string;
  at: string;
  done?: 'joined' | 'no';
}

export interface Gullak {
  /** 'fixed': the same coin every day. 'rising': day 1 = step, day 2 = 2 × step, and so on. */
  mode: 'fixed' | 'rising';
  step: number;
  days: number;
  /** Days a coin went in. */
  drops: ISODate[];
  broken?: boolean;
}

export interface Bhisi {
  id: string;
  name: string;
  emoji: string;
  /** Each person puts in this much every round. */
  amount: number;
  /** Person ids, including 'me'. */
  members: string[];
  /** One round a month: the pot goes to one person each round, drawn by lucky chit. */
  rounds: BhisiRound[];
  createdAt: ISODate;
  /** Date of the first draw; then the same date each month. */
  start?: ISODate;
  /** Shared with the members through an invite link; the draw then happens on PULSE's server. */
  share?: BhisiShare;
}

export interface BhisiShare {
  bid: string;
  /** Seals what members publish. Only ever travels inside the invite link. */
  key: string;
  /** This phone's seat. */
  mid: string;
  token: string;
  owner?: boolean;
  /** Seat id (member id, or an organiser's name-only seat) → person id here ('me' for mine). */
  seats: Record<string, string>;
  /** Organiser: people added by name, until they join with the link. */
  ghosts?: { id: string; name: string; pid: string }[];
  /** Organiser: rounds marked paid for other people, by seat id. */
  marks?: Record<string, number[]>;
  /** The server's seat list is locked (the draws have started). */
  locked?: boolean;
  /** Members: the organiser, as a person here (members pay them; they pay the winner). */
  org?: string;
}

export interface BhisiRound {
  date: ISODate;
  paid: string[];
  winner?: string;
  drawnAt?: ISODate;
  /** Exact time of the draw, and who pressed draw (person id here). */
  at?: string;
  drawnBy?: string;
  /** How many chits were in the matka for this round. */
  pool?: number;
  /** When each person paid this round (person id → time). Paying early adds a little luck. */
  paidAt?: Record<string, string>;
  /** Tickets each person had in this round's draw (person id → tickets), once it's drawn. */
  odds?: Record<string, number>;
  /** I watched this round's chit come out (or drew it myself). */
  seen?: boolean;
  /** The transfer recorded when I paid this round / when I won it. */
  myTx?: string;
  wonTx?: string;
  /** Shared: who the server had as paid at the last sync (person ids). Tells a change made on this
   *  phone (send it) from one made by someone else (take it). */
  srv?: string[];
  /** Organiser: I've sent this round's pot to the winner. */
  potSent?: boolean;
}

