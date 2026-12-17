// Announcement emails to everyone with a PULSE account (first one: Bhisi and Gullak).
//
// Used from the private stats page (/stats/announce/), with the stats key:
//   GET  /api/announce?status=1        -> who would get it, how many went out, today's count
//   GET  /api/announce?preview=1       -> the email as a web page
//   POST /api/announce { action: 'test' }  -> one copy to the owner (FEEDBACK_TO)
//   POST /api/announce { action: 'send' }  -> the next batch (refused until a test copy went out)
// And for everyone, no key:
//   GET or POST /api/announce?u=<uid>&t=<token>  -> unsubscribe (POST is Gmail's one-click)
//
// Rules: each person is claimed before their email goes out, so nobody gets it twice, even when
// "send" is pressed twice at once. A failed batch is marked failed, never resent. A daily cap keeps
// PULSE inside Resend's daily limit (login codes need room too).
//
// Stored in the 'pulse-accounts' store, next to the accounts:
//   news/secret                  -> { k }   signs unsubscribe links (made once)
//   news/off/<uid>               -> { at }  unsubscribed from announcements
//   news/<campaign>/test         -> { at }  a test copy went to the owner
//   news/<campaign>/claim/<uid>  -> { at }  this person's email went out (or was tried)
//   news/<campaign>/fail/<uid>   -> { at }  ...and the batch failed
//   news/day/<YYYY-MM-DD>/<i>    -> { at }  one of that India day's PER_DAY sending slots, taken
//                                           once (onlyIfNew), so two presses can't go past the cap
import type { Account, AuthStore } from './auth';
import { EMAIL, SITE, announceEmail, esc, wrappedEmail, type Mail } from './emails';
import { checkAdmin } from './admin';

export { announceEmail, wrappedEmail };

/** Every email PULSE has sent to everyone. `opens`: the India day it may go out from (sending before is refused). */
export const CAMPAIGNS: Record<string, { email: (name: string, unsubUrl: string) => Mail; opens?: string; label: string }> = {
  'bhisi-gullak-2026-10': { email: announceEmail, label: 'Bhisi and Gullak' },
  'wrapped-2026': { email: (name, unsub) => wrappedEmail(name, unsub, 2026), opens: '2026-12-26', label: 'Wrapped 2026' },
};
export const BHISI_CAMPAIGN = 'bhisi-gullak-2026-10';
/** The current one: what the stats page shows and the daily run sends. */
export const CAMPAIGN = 'wrapped-2026';
const PER_RUN = 80;
const PER_DAY = 90;
/** Resend's batch API takes at most 100 emails per call. */
const MAX_BATCH = 100;

export interface AnnounceCtx {
  store: AuthStore;
  /** Sends many emails in one go (Resend's batch API). Null when email isn't set up. */
  send: ((mails: { to: string; mail: Mail }[]) => Promise<boolean>) | null;
  /** Where the test copy goes: the owner's own address. */
  owner: string;
  /** SHA-256 of the stats key. */
  keyHash: string;
  /** Shown on the stats page: who the emails come from. */
  from?: string;
  /** False when the sender is Resend's sandbox address, which only delivers to the owner. */
  canBroadcast?: boolean;
  perRun?: number;
  perDay?: number;
  now?: Date;
  /** Which email this run is about (default: CAMPAIGN). The stats page can also pick one with ?campaign=. */
  campaign?: string;
}

type Person = { uid: string; email: string; name: string };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const page = (title: string, line: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>` +
      `<body style="margin:0;background:#F6F5F2;color:#17140F;font-family:-apple-system,'Segoe UI',Roboto,sans-serif"><div style="max-width:420px;margin:18vh auto 0;padding:0 20px;text-align:center">` +
      `<div style="font-weight:800;font-size:24px;letter-spacing:-0.5px">PULSE<span style="color:#EC5B2B">.</span></div><h1 style="font-size:22px;margin:22px 0 8px">${esc(title)}</h1><p style="color:#57524A;line-height:1.5">${esc(line)}</p>` +
      `<p><a href="${SITE}" style="color:#17140F;font-weight:700">Open PULSE</a></p></div></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } },
  );

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const get = <T>(store: AuthStore, key: string) => store.get(key, { type: 'json' }) as Promise<T | null>;
const same = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

async function secret(store: AuthStore): Promise<string> {
  const have = await get<{ k: string }>(store, 'news/secret');
  if (have?.k) return have.k;
  const k = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  await store.setJSON('news/secret', { k }, { onlyIfNew: true });
  return (await get<{ k: string }>(store, 'news/secret'))!.k;
}

async function token(store: AuthStore, uid: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(await secret(store)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`unsub:${uid}`))).slice(0, 32);
}

const unsubUrl = async (store: AuthStore, uid: string) => `${SITE}/api/announce?u=${encodeURIComponent(uid)}&t=${await token(store, uid)}`;

/** Everyone with a live account and a real email address, in member order. */
async function people(store: AuthStore): Promise<Person[]> {
  const highest = (await get<{ n: number }>(store, 'meta/count'))?.n ?? 0;
  const out: Person[] = [];
  for (let i = 1; i <= highest; i += 25) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(25, highest - i + 1) }, async (_, j) => {
        const n = i + j;
        const claim = await get<{ uid: string }>(store, `n/${n}`);
        const a = claim ? await get<Account>(store, `acct/${claim.uid}`) : null;
        return a && a.n === n && EMAIL.test(a.email ?? '') ? { uid: a.uid, email: a.email, name: a.name ?? '' } : null;
      }),
    );
    for (const p of batch) if (p) out.push(p);
  }
  return out;
}

const keys = async (store: AuthStore, prefix: string) => new Set((await store.list({ prefix })).blobs.map((b) => b.key.slice(prefix.length)));

async function overview(ctx: AnnounceCtx, campaign = ctx.campaign ?? CAMPAIGN) {
  const { store } = ctx;
  const all = await people(store);
  const [off, claimed, failed] = await Promise.all([keys(store, 'news/off/'), keys(store, `news/${campaign}/claim/`), keys(store, `news/${campaign}/fail/`)]);
  const today = istDay(ctx.now ?? new Date());
  const used = (await keys(store, `news/day/${today}/`)).size;
  const pending = all.filter((p) => !off.has(p.uid) && !claimed.has(p.uid));
  return {
    all,
    pending,
    used,
    today,
    body: {
      campaign,
      label: CAMPAIGNS[campaign]?.label ?? campaign,
      opens: CAMPAIGNS[campaign]?.opens ?? null,
      subject: (CAMPAIGNS[campaign]?.email ?? announceEmail)('', '').subject,
      total: all.length,
      sent: [...claimed].filter((u) => !failed.has(u)).length,
      failed: failed.size,
      off: all.filter((p) => off.has(p.uid)).length,
      left: pending.length,
      tested: !!(await get(store, `news/${campaign}/test`)),
      emailOn: !!ctx.send,
      canBroadcast: ctx.canBroadcast !== false,
      from: ctx.from ?? '',
      perRun: perRun(ctx),
      perDay: ctx.perDay ?? PER_DAY,
      sentToday: used,
    },
  };
}

const perRun = (ctx: AnnounceCtx) => Math.max(1, Math.min(ctx.perRun ?? PER_RUN, MAX_BATCH));

/** Takes one of today's sending slots. False when all of them are gone. Safe when presses overlap. */
async function takeSlot(store: AuthStore, day: string, from: number, perDay: number, at: string): Promise<boolean> {
  for (let i = Math.max(0, from); i < perDay; i++) {
    const res = (await store.setJSON(`news/day/${day}/${i}`, { at }, { onlyIfNew: true })) as { modified?: boolean } | undefined;
    if (res?.modified !== false) return true;
  }
  return false;
}

function withHeaders(mail: Mail, link: string, owner: string): Mail {
  return { ...mail, replyTo: owner || undefined, headers: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

async function trySend(ctx: AnnounceCtx, mails: { to: string; mail: Mail }[]) {
  try {
    return await ctx.send!(mails);
  } catch (e) {
    console.error('announce send error', e);
    return false;
  }
}

const LIMIT = (perDay: number) => `Today’s limit of ${perDay} announcement emails is reached. Press again tomorrow.`;

/**
 * Sends the next batch of a campaign: used by the stats page's Send button and by the daily run
 * (netlify/functions/announce-cron.ts). Refused before the campaign's day, before a test copy went
 * out, and with Resend's test sender.
 */
export async function sendNext(ctx: AnnounceCtx): Promise<{ status: number; body: Record<string, unknown> }> {
  const { store } = ctx;
  const campaign = ctx.campaign ?? CAMPAIGN;
  const def = CAMPAIGNS[campaign];
  if (!def) return { status: 400, body: { error: 'Unknown campaign.' } };
  if (!ctx.send) return { status: 503, body: { error: 'Email is off: RESEND_API_KEY and a sender (AUTH_FROM or FEEDBACK_FROM) are needed in Netlify.' } };
  const o = await overview(ctx, campaign);
  const perDay = ctx.perDay ?? PER_DAY;
  if (def.opens && o.today < def.opens) return { status: 409, body: { ...o.body, error: `This one goes out from ${def.opens}. Send yourself the test copy until then.` } };
  if (ctx.canBroadcast === false) return { status: 503, body: { error: 'The sender is Resend’s test address, which only delivers to you. Verify pulsemoney.in in Resend and set AUTH_FROM (e.g. PULSE <hello@pulsemoney.in>) in Netlify first.' } };
  if (!o.body.tested) return { status: 409, body: { ...o.body, error: 'Send yourself the test copy first, and check it in your inbox.' } };
  const room = perDay - o.used;
  if (room <= 0) return { status: 429, body: { ...o.body, error: LIMIT(perDay) } };
  const take = Math.min(perRun(ctx), room);
  const at = (ctx.now ?? new Date()).toISOString();
  const batch: Person[] = [];
  let full = false;
  for (const p of o.pending) {
    if (batch.length >= take) break;
    const res = (await store.setJSON(`news/${campaign}/claim/${p.uid}`, { at }, { onlyIfNew: true })) as { modified?: boolean } | undefined;
    if (res?.modified === false) continue; // another press got this person first
    // Each email also needs one of today's slots; when they're gone, hand the person back and stop.
    if (!(await takeSlot(store, o.today, o.used + batch.length, perDay, at))) {
      await store.delete(`news/${campaign}/claim/${p.uid}`);
      full = true;
      break;
    }
    batch.push(p);
  }
  if (!batch.length) {
    const now = await overview(ctx, campaign);
    return full ? { status: 429, body: { ...now.body, sent: 0, failed: 0, error: LIMIT(perDay) } } : { status: 200, body: { ...now.body, sent: 0, failed: 0 } };
  }
  const mails = await Promise.all(
    batch.map(async (p) => {
      const link = await unsubUrl(store, p.uid);
      return { to: p.email, mail: withHeaders(def.email(p.name, link), link, ctx.owner) };
    }),
  );
  const ok = await trySend(ctx, mails);
  if (!ok) await Promise.all(batch.map((p) => store.setJSON(`news/${campaign}/fail/${p.uid}`, { at })));
  const after = await overview(ctx, campaign);
  return { status: ok ? 200 : 502, body: { ...after.body, ok, sent: ok ? batch.length : 0, failed: ok ? 0 : batch.length, totalSent: after.body.sent, totalFailed: after.body.failed } };
}

export async function handleAnnounce(req: Request, ctx: AnnounceCtx): Promise<Response> {
  const url = new URL(req.url);
  const { store } = ctx;

  // --- Unsubscribe: anyone with a signed link, no key ---
  if (url.searchParams.has('u')) {
    const uid = url.searchParams.get('u') ?? '';
    const t = url.searchParams.get('t') ?? '';
    if (!/^[\w-]{1,64}$/.test(uid) || !/^[0-9a-f]{32}$/.test(t) || !same(t, await token(store, uid))) return page('This link doesn’t work', 'It may be cut off. Try the link from the email again.', 400);
    await store.setJSON(`news/off/${uid}`, { at: (ctx.now ?? new Date()).toISOString() });
    return req.method === 'POST' ? json({ ok: true }) : page('You’re unsubscribed', 'You won’t get announcement emails from PULSE any more. Login codes still work as usual.');
  }

  // --- Everything else is for the owner only ---
  const denied = await checkAdmin(req, ctx.keyHash, store);
  if (denied) return denied;

  const body = req.method === 'POST' ? ((await req.json().catch(() => null)) as { action?: string; campaign?: string } | null) : null;
  const asked = url.searchParams.get('campaign') ?? body?.campaign;
  if (asked && !CAMPAIGNS[asked]) return json({ error: 'Unknown campaign.' }, 400);
  const campaign = asked ?? ctx.campaign ?? CAMPAIGN;
  const def = CAMPAIGNS[campaign];
  const cx: AnnounceCtx = { ...ctx, campaign };

  if (req.method === 'GET') {
    if (url.searchParams.has('status')) return json((await overview(cx)).body);
    if (url.searchParams.has('preview')) {
      const html = def.email('Krishna', `${SITE}/api/announce?u=preview&t=preview`).html;
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    }
    return json({ error: 'bad request' }, 400);
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const action = body?.action;
  if (action !== 'test' && action !== 'send' && action !== 'retry') return json({ error: 'bad request' }, 400);

  // Put the people from a failed batch back in the queue, so the next press sends to them.
  if (action === 'retry') {
    const failed = await keys(store, `news/${campaign}/fail/`);
    await Promise.all([...failed].map(async (uid) => {
      await store.delete(`news/${campaign}/claim/${uid}`);
      await store.delete(`news/${campaign}/fail/${uid}`);
    }));
    return json({ ...(await overview(cx)).body, retried: failed.size });
  }
  if (!ctx.send) return json({ error: 'Email is off: RESEND_API_KEY and a sender (AUTH_FROM or FEEDBACK_FROM) are needed in Netlify.' }, 503);

  if (action === 'test') {
    const o = await overview(cx);
    const perDay = ctx.perDay ?? PER_DAY;
    if (perDay - o.used <= 0) return json({ ...o.body, error: LIMIT(perDay) }, 429);
    if (!EMAIL.test(ctx.owner)) return json({ error: 'FEEDBACK_TO is not a valid email address.' }, 400);
    const me = o.all.find((p) => p.email.toLowerCase() === ctx.owner.toLowerCase());
    const link = await unsubUrl(store, me?.uid ?? 'owner-test');
    if (!(await takeSlot(store, o.today, o.used, perDay, (ctx.now ?? new Date()).toISOString()))) return json({ ...o.body, error: LIMIT(perDay) }, 429);
    const ok = await trySend(ctx, [{ to: ctx.owner, mail: withHeaders(def.email(me?.name ?? 'Krishna', link), link, '') }]);
    if (!ok) return json({ ok: false, error: 'Resend did not accept the test email. Check the Netlify function log.' }, 502);
    await store.setJSON(`news/${campaign}/test`, { at: (ctx.now ?? new Date()).toISOString() });
    return json({ ok: true, to: ctx.owner });
  }

  // action === 'send'
  const r = await sendNext(cx);
  return json(r.body, r.status);
}
