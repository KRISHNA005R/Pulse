// The Wrapped email, sent by itself: every morning from 26 December (11:13 in India), the next batch
// of people gets it, inside the daily limit, until everyone has. Nothing goes out before a test copy
// went to the owner (stats page: /stats/announce/ → Send test), so a broken email can't go to everyone.
// Safe to run any number of times: each person is claimed once.
import { getStore } from '@netlify/blobs';
import { CAMPAIGN, CAMPAIGNS, sendNext } from '../lib/announce';
import type { AuthStore } from '../lib/auth';
import { adminKeyHash } from '../lib/admin';
import { DEFAULT_TO } from './feedback';
import { sender } from './announce';

export default async () => {
  const from = process.env.ANNOUNCE_FROM || process.env.AUTH_FROM || process.env.FEEDBACK_FROM || '';
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const opens = CAMPAIGNS[CAMPAIGN]?.opens;
  // Only the 5 weeks after it opens: an old campaign never wakes up again.
  if (!opens || today < opens || today > new Date(Date.parse(opens) + 35 * 86400_000).toISOString().slice(0, 10)) {
    return new Response(JSON.stringify({ skipped: 'not sending today', campaign: CAMPAIGN }), { headers: { 'content-type': 'application/json' } });
  }
  const ctx = {
    store: getStore({ name: 'pulse-accounts', consistency: 'strong' }) as unknown as AuthStore,
    send: sender(),
    owner: process.env.FEEDBACK_TO || DEFAULT_TO,
    keyHash: adminKeyHash(),
    from,
    canBroadcast: !!from && !/@resend\.dev\b/i.test(from),
    perRun: Number(process.env.ANNOUNCE_PER_RUN) || undefined,
    perDay: Number(process.env.ANNOUNCE_PER_DAY) || undefined,
    campaign: CAMPAIGN,
  };
  // Batches until today's limit is used (a batch is at most 80 emails).
  let r = await sendNext(ctx);
  let total = Number(r.body.sent ?? 0);
  for (let i = 0; i < 3 && r.status === 200 && Number(r.body.sent ?? 0) > 0 && Number(r.body.left ?? 0) > 0; i++) {
    r = await sendNext(ctx);
    total += Number(r.body.sent ?? 0);
  }
  r = { ...r, body: { ...r.body, sent: total } };
  const { sent, left, error } = r.body as { sent?: number; left?: number; error?: string };
  console.log('announce-cron', CAMPAIGN, JSON.stringify({ status: r.status, sent, left, error }));
  return new Response(JSON.stringify({ campaign: CAMPAIGN, status: r.status, sent, left, error }), { headers: { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' } });
};

export const config = { schedule: '43 5 * * *' };
