import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../store/store';
import { useUI } from '../store/ui';
import { buildWrapped, MONTHS, wrappedPrompt, wrappedYear, type Wrapped } from '../lib/wrapped';
import { drawWrappedCard } from '../lib/wrappedArt';
import { cardBlob, ensureFonts } from '../lib/cardArt';
import { Icon } from './ui/Icon';

// PULSE Wrapped: the year as story slides, like Spotify Wrapped. Tap the right side for the next
// slide, the left side to go back. The last slide is the share card, with Share and Save.
// Flat brand colours only (Persimmon, Ink, Paper and their tints from the brand book).

const INK = '#17140F';
const NIGHT = '#12110F';
const PAPER = '#FFFBF4';
const ORANGE = '#EC5B2B';
const ORANGE_INK = '#AD431F';
const NIGHT_ORANGE = '#F18460';
const TINT = '#F5E1D8';
const EMBER = '#3E2015';
const GREEN = '#56C88E';

type SlideId = 'open' | 'top' | 'places' | 'months' | 'habits' | 'wins' | 'persona' | 'card';

function Bars({ i, n, dark }: { i: number; n: number; dark?: boolean }) {
  return (
    <div className="absolute inset-x-3.5 top-3 flex gap-1" aria-hidden="true">
      {Array.from({ length: n }, (_, k) => (
        <span key={k} className="h-[3px] flex-1 rounded-full" style={{ background: k <= i ? (dark ? INK : '#fff') : dark ? 'rgba(23,20,15,.2)' : 'rgba(255,255,255,.3)' }} />
      ))}
    </div>
  );
}

const Mark = ({ color = PAPER }: { color?: string }) => (
  <span className="display text-[15px] tracking-tight" style={{ color }}>
    PULSE<span style={{ color: ORANGE }}>.</span>
  </span>
);

const Kicker = ({ children, color }: { children: ReactNode; color: string }) => (
  <p className="text-[11px] font-extrabold tracking-[.16em]" style={{ color }}>
    {children}
  </p>
);

const Frame = ({ bg, fg, children, i, n, dark }: { bg: string; fg: string; children: ReactNode; i: number; n: number; dark?: boolean }) => (
  <div className="flex h-full flex-col p-5 pt-8" style={{ background: bg, color: fg }}>
    <Bars i={i} n={n} dark={dark} />
    {children}
  </div>
);

const times = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;

function Slide({ w, id, i, n }: { w: Wrapped; id: SlideId; i: number; n: number }) {
  if (id === 'open')
    return (
      <Frame bg={NIGHT} fg={PAPER} i={i} n={n}>
        <Kicker color={NIGHT_ORANGE}>PULSE WRAPPED</Kicker>
        <p className="display mt-6 text-[96px] leading-[.85] tracking-[-0.05em]" style={{ color: ORANGE }}>
          {w.year}
        </p>
        <p className="display mt-1 text-[44px] leading-none tracking-tight">wrapped.</p>
        <p className="mt-5 text-[15px] leading-snug opacity-80">
          {w.days} days. {w.logged.toLocaleString('en-IN')} things logged.
          <br />
          No cap, you showed up. Let’s get into it.
        </p>
        <div className="relative mx-auto mt-auto h-[150px] w-[150px]" aria-hidden="true">
          <span className="absolute inset-0 rounded-full" style={{ background: EMBER }} />
          <span className="absolute inset-[30px] rounded-full motion-safe:animate-pulse" style={{ background: ORANGE }} />
          <span className="absolute inset-[62px] rounded-full" style={{ background: PAPER }} />
        </div>
        <div className="mt-6 flex items-center justify-between text-[11px] font-bold opacity-80">
          <Mark />
          <span>Tap to start →</span>
        </div>
      </Frame>
    );
  if (id === 'top') {
    const top = w.top[0];
    return (
      <Frame bg={ORANGE} fg={INK} i={i} n={n} dark>
        <Kicker color={INK}>WHERE YOUR YEAR WENT</Kicker>
        <p className="display mt-5 text-[84px] leading-none tracking-tight">{top.pct}%</p>
        <p className="display mt-2 text-[23px] leading-tight tracking-tight">
          of your everyday spending was {top.emoji} {top.name.toLowerCase()}.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          {w.top.map((t) => (
            <div key={t.category} className="grid grid-cols-[minmax(0,46%)_1fr] items-center gap-2.5">
              <span className="truncate text-[12.5px] font-extrabold">
                {t.emoji} {t.name} {t.pct}%
              </span>
              <span className="h-2.5 rounded-full" style={{ background: INK, width: `${Math.max(8, (t.pct / Math.max(1, top.pct)) * 100)}%` }} />
            </div>
          ))}
        </div>
        <p className="mt-auto text-[13px] font-bold">Rent, bills and EMIs not counted. Those aren’t a vibe.</p>
      </Frame>
    );
  }
  if (id === 'places') {
    const [first, ...rest] = w.places;
    return (
      <Frame bg={TINT} fg={INK} i={i} n={n} dark>
        <Kicker color={ORANGE_INK}>YOUR RIDE OR DIE</Kicker>
        <p className="display mt-6 break-words text-[46px] leading-[.95] tracking-tight">{first.name}</p>
        <p className="display mt-3 text-[22px] leading-tight">
          <span style={{ color: ORANGE_INK }}>{times(first.count)}</span> this year. That’s commitment. 🫶
        </p>
        {rest.length > 0 && (
          <div className="mt-6 flex flex-col gap-2">
            {rest.map((p, k) => (
              <div key={p.name} className="flex items-center gap-3 rounded-2xl px-3.5 py-3" style={{ background: PAPER }}>
                <span className="display text-[18px]" style={{ color: ORANGE_INK }}>
                  #{k + 2}
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{p.name}</span>
                <span className="text-[13px] font-semibold opacity-75">{times(p.count)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="mt-auto text-[13px] font-bold">Counted from what you logged.</p>
      </Frame>
    );
  }
  if (id === 'months')
    return (
      <Frame bg={INK} fg={PAPER} i={i} n={n}>
        <Kicker color={NIGHT_ORANGE}>YOUR YEAR, MONTH BY MONTH</Kicker>
        <p className="display mt-4 text-[27px] leading-[1.05] tracking-tight">
          {w.peak ? (
            <>
              <span style={{ color: ORANGE }}>{w.peak.month}</span> went off. 🎉
            </>
          ) : (
            'Every month tells a story.'
          )}
        </p>
        {w.peak && w.peak.pctAbove > 0 && <p className="mt-1.5 text-[14px] opacity-80">{w.peak.pctAbove}% above your usual month.</p>}
        <div className="mt-6 flex h-[180px] items-end gap-[5px]" role="img" aria-label="Everyday spending by month">
          {w.months.map((v, k) => (
            <div key={k} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
              <span
                className="w-full rounded-[5px]"
                style={{
                  height: v == null ? 4 : `${Math.max(4, v * 100)}%`,
                  background: v == null ? 'rgba(255,251,244,.14)' : MONTHS[k] === w.peak?.month ? ORANGE : MONTHS[k] === w.calm?.month ? GREEN : 'rgba(255,251,244,.42)',
                }}
              />
              <span className="text-[10px] font-bold opacity-70">{MONTHS[k][0]}</span>
            </div>
          ))}
        </div>
        {w.calm && (
          <p className="mt-auto text-[14px] font-semibold leading-snug">
            <span style={{ color: GREEN }}>{w.calm.month}</span> was your calm era 🧘 {w.calm.pctBelow}% below usual.
          </p>
        )}
      </Frame>
    );
  if (id === 'habits')
    return (
      <Frame bg={PAPER} fg={INK} i={i} n={n} dark>
        <Kicker color={ORANGE_INK}>YOUR HABITS</Kicker>
        <p className="display mt-3 text-[28px] leading-[1.05] tracking-tight">{w.noSpendDays >= w.days * 0.3 || w.bestStreak >= 21 ? 'Lowkey disciplined. 👀' : 'Chaotic but trying. 🌀'}</p>
        <div className="mt-3 rounded-2xl p-3.5" style={{ background: TINT }}>
          <p className="display text-[30px] leading-none">{w.noSpendDays}</p>
          <p className="mt-1 text-[12.5px] font-semibold opacity-85">no-spend {w.noSpendDays === 1 ? 'day' : 'days'} 🧘</p>
        </div>
        <div className="mt-2.5 rounded-2xl p-3.5" style={{ background: INK, color: PAPER }}>
          <p className="display text-[30px] leading-none" style={{ color: ORANGE }}>
            {w.bestStreak} {w.bestStreak === 1 ? 'day' : 'days'}
          </p>
          <p className="mt-1 text-[12.5px] font-semibold opacity-85">longest logging streak 🔥</p>
        </div>
        {w.spendiestDay && (
          <div className="mt-2.5 rounded-2xl p-3.5" style={{ background: TINT }}>
            <p className="display text-[30px] leading-none">{w.spendiestDay}</p>
            <p className="mt-1 text-[12.5px] font-semibold opacity-85">hit different 💸 your spendiest day</p>
          </div>
        )}
      </Frame>
    );
  if (id === 'wins') {
    const wins: { big: string; small: string }[] = [];
    if (w.savedPct >= 5) wins.push({ big: `${w.savedPct}%`, small: 'of what came in, saved or invested' });
    if (w.plansDone > 0) wins.push({ big: String(w.plansDone), small: `${w.plansDone === 1 ? 'plan' : 'plans'} done and dusted 🎯` });
    if (w.gullaks > 0) wins.push({ big: String(w.gullaks), small: `${w.gullaks === 1 ? 'gullak' : 'gullaks'} smashed 🏺` });
    if (w.splitPeople > 0) wins.push({ big: String(w.splitPeople), small: `${w.splitPeople === 1 ? 'friend' : 'friends'} you split with. No awkward maths. 🤝` });
    if (!wins.length) wins.push({ big: String(w.days), small: 'days of knowing where your money went' });
    return (
      <Frame bg={NIGHT} fg={PAPER} i={i} n={n}>
        <Kicker color={GREEN}>YOUR BIGGEST Ws</Kicker>
        <p className="display mt-4 text-[30px] leading-[1.02] tracking-tight">Big year energy. 🏆</p>
        <div className="mt-5 flex flex-col gap-2.5">
          {wins.slice(0, 3).map((x) => (
            <div key={x.small} className="rounded-2xl px-4 py-3.5" style={{ background: '#1C1A17' }}>
              <p className="display text-[34px] leading-none" style={{ color: GREEN }}>
                {x.big}
              </p>
              <p className="mt-1.5 text-[13px] font-semibold opacity-85">{x.small}</p>
            </div>
          ))}
        </div>
        <div className="mt-auto flex items-center justify-between text-[11px] font-bold opacity-80">
          <Mark />
          <span>Your personality next →</span>
        </div>
      </Frame>
    );
  }
  return (
    <Frame bg={ORANGE} fg={INK} i={i} n={n} dark>
      <Kicker color={INK}>YOUR MONEY PERSONALITY</Kicker>
      <p className="mt-10 text-[76px] leading-none">{w.persona.emoji}</p>
      <p className="display mt-4 text-[38px] leading-[.98] tracking-tight">{w.persona.name}</p>
      <p className="mt-4 rounded-2xl p-4 text-[15px] font-semibold leading-snug" style={{ background: INK, color: PAPER }}>
        {w.persona.line}
      </p>
      <p className="mt-auto text-[13px] font-bold">One more: your card to share →</p>
    </Frame>
  );
}

export function WrappedStory({ year }: { year?: number }) {
  const store = useStore();
  const { state } = store;
  const y = year ?? wrappedYear(state.today) ?? Number(state.today.slice(0, 4));
  const w = useMemo(() => buildWrapped(state, y), [state, y]);
  const slides = useMemo<SlideId[]>(
    () => ['open', ...(w.top.length ? (['top'] as const) : []), ...(w.places.length ? (['places'] as const) : []), 'months', 'habits', 'wins', 'persona', 'card'],
    [w],
  );
  const n = slides.length;
  const [i, setI] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [canShare, setCanShare] = useState(false);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Opening it counts as watched, so the Home card goes away.
  useEffect(() => {
    if (state.settings.wrappedSeen !== String(y)) store.updateSettings({ wrappedSeen: String(y) });
    try {
      const f = new File([new Blob([''])], 'x.png', { type: 'image/png' });
      setCanShare(!!navigator.canShare && navigator.canShare({ files: [f] }));
    } catch {
      setCanShare(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slides move on by themselves, like stories (not with reduced motion, and not on the last one).
  useEffect(() => {
    if (reduced || i >= n - 1 || !w.enough) return;
    const t = window.setTimeout(() => setI((x) => Math.min(n - 1, x + 1)), 7000);
    return () => window.clearTimeout(t);
  }, [i, n, reduced, w.enough]);

  useEffect(() => {
    if (slides[i] !== 'card' || !canvas.current) return;
    let alive = true;
    void ensureFonts().then(() => alive && canvas.current && drawWrappedCard(canvas.current, w));
    return () => {
      alive = false;
    };
  }, [i, w, slides]);

  const file = async () => {
    const c = canvas.current;
    if (!c) return null;
    const blob = await cardBlob(c);
    return blob ? new File([blob], `pulse-wrapped-${w.year}.png`, { type: 'image/png' }) : null;
  };
  const share = async () => {
    const f = await file();
    if (!f) return;
    try {
      await navigator.share({ files: [f], text: `My ${w.year} on PULSE, wrapped 🎁 pulsemoney.in` });
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') store.toast({ text: 'Sharing was blocked. Save the image and post it from Instagram instead.' });
    }
  };
  const save = async () => {
    const f = await file();
    if (!f) return;
    const href = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = href;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 4000);
    store.toast({ text: 'Saved. Post it to your story 📸' });
  };

  if (!w.enough)
    return (
      <div className="py-10 text-center" data-testid="wrapped-thin">
        <p className="text-[44px]">🎁</p>
        <p className="display mt-3 text-[22px]">Not enough for a Wrapped yet</p>
        <p className="mx-auto mt-2 max-w-[300px] text-[14.5px] text-ink2">Log what you spend and your {w.year + 1} Wrapped will be a big one.</p>
      </div>
    );

  return (
    <div className="flex flex-col items-center" data-testid="wrapped">
      <div className="relative aspect-[9/16] w-full max-w-[340px] select-none overflow-hidden rounded-[26px]" style={{ maxHeight: '70svh' }} data-testid="wrapped-slide" data-slide={slides[i]}>
        {slides[i] !== 'card' ? (
          <Slide w={w} id={slides[i]} i={i} n={n} />
        ) : (
          <div className="relative h-full w-full" style={{ background: ORANGE }}>
            <canvas ref={canvas} data-testid="wrapped-card" width={1080} height={1920} className="h-full w-full" aria-label={`Share card: ${w.year} wrapped. ${w.chips.join(', ')}`} role="img" />
            <Bars i={i} n={n} dark />
          </div>
        )}
        {/* Tap zones: left goes back, right goes on. */}
        {i > 0 && <button type="button" aria-label="Previous slide" className="absolute inset-y-0 left-0 w-[32%]" onClick={() => setI(i - 1)} />}
        {i < n - 1 && <button type="button" aria-label="Next slide" className="absolute inset-y-0 right-0 w-[68%]" onClick={() => setI(i + 1)} />}
      </div>
      {slides[i] === 'card' ? (
        <div className="mt-4 grid w-full max-w-[340px] grid-cols-2 gap-2">
          {canShare ? (
            <button type="button" className="btn-accent" onClick={share}>
              <Icon name="share" size={17} /> Share to story
            </button>
          ) : null}
          <button type="button" className={canShare ? 'btn-quiet' : 'btn-accent col-span-2'} onClick={save}>
            <Icon name="download" size={17} /> Save image
          </button>
        </div>
      ) : (
        <p className="mt-3 text-[12.5px] text-ink3">Tap the right side for the next slide</p>
      )}
    </div>
  );
}

/** Home: "Your 2026 Wrapped is here" from 26 December to 31 January, until watched. */
export function WrappedOffer() {
  const store = useStore();
  const ui = useUI();
  const p = useMemo(() => wrappedPrompt(store.state), [store.state]);
  if (!p || store.state.mode !== 'personal') return null;
  return (
    <section data-testid="wrapped-offer" aria-label="PULSE Wrapped" className="flex items-center gap-3 rounded-3xl p-4" style={{ background: ORANGE, color: INK }}>
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-[26px]" style={{ background: INK }} aria-hidden="true">
        🎁
      </span>
      <div className="min-w-0 flex-1">
        <p className="display text-[16px] leading-tight">Your {p.year} Wrapped is here</p>
        <p className="mt-0.5 text-[13px] font-medium">Your year in money. Made to share.</p>
        <button type="button" className="mt-2 rounded-full px-3.5 py-1.5 text-[13px] font-bold" style={{ background: INK, color: PAPER }} onClick={() => ui.openSheet({ type: 'wrapped', year: p.year })}>
          Unwrap it 🎁
        </button>
      </div>
      <button type="button" aria-label="Not now" className="tap -mr-1 -mt-8 grid h-9 w-9 shrink-0 place-items-center rounded-full opacity-70 hover:opacity-100" onClick={() => store.updateSettings({ wrappedSeen: String(p.year) })}>
        <Icon name="x" size={16} />
      </button>
    </section>
  );
}
