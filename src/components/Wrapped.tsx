import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../store/store';
import { useUI } from '../store/ui';
import { buildWrapped, MONTHS, wrappedPrompt, wrappedYear, type ArtKey, type Wrapped } from '../lib/wrapped';
import { ART } from '../lib/wrappedArtFiles';
import '@fontsource/kalam/700.css';
import { drawWrappedCard } from '../lib/wrappedArt';
import { cardBlob, ensureFonts } from '../lib/cardArt';
import { Icon } from './ui/Icon';

// PULSE Wrapped: the year as story slides, like Spotify Wrapped. Tap the right side for the next
// slide, the left side to go back. The last slide is the share card, with Share and Save.
//
// The look is a hand-made collage, not a template: paper with print grain, PULSE illustrations cut
// out on bold shapes (the same pink, cobalt, green and orange as the illustrations), handwritten
// notes, hand-drawn circles and arrows, stickers and tape. Every slide has its own layout.

const INK = '#17140F';
const PAPER = '#FFFBF4';
const ORANGE = '#EC5B2B';
const ORANGE_INK = '#AD431F';
const TINT = '#F5E1D8';
// The shape colours from the PULSE illustrations.
const PINK = '#F72AA3';
const COBALT = '#0B3DE6';
const GREEN = '#0E8C5B';
const HAND = "'Kalam', 'Comic Sans MS', cursive";

type SlideId = 'open' | 'top' | 'places' | 'months' | 'habits' | 'wins' | 'persona' | 'card';

/** Print grain over a whole slide (an SVG noise tile). */
const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.09 0 0 0 0 0.08 0 0 0 0 0.06 0 0 0 .5 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

function Bars({ i, n, light }: { i: number; n: number; light?: boolean }) {
  return (
    <div className="absolute inset-x-3.5 top-3 z-20 flex gap-1" aria-hidden="true">
      {Array.from({ length: n }, (_, k) => (
        <span key={k} className="h-[3px] flex-1 rounded-full" style={{ background: k <= i ? (light ? PAPER : INK) : light ? 'rgba(255,251,244,.3)' : 'rgba(23,20,15,.18)' }} />
      ))}
    </div>
  );
}

/** A slide: a colour, the grain on top, things placed by hand. */
const Frame = ({ bg, children, i, n, light }: { bg: string; children: ReactNode; i: number; n: number; light?: boolean }) => (
  <div className="relative h-full overflow-hidden" style={{ background: bg, color: light ? PAPER : INK }}>
    {children}
    <div className="pointer-events-none absolute inset-0 z-10 opacity-[.22] mix-blend-multiply" style={{ backgroundImage: GRAIN }} aria-hidden="true" />
    <Bars i={i} n={n} light={light} />
  </div>
);

/** Anything placed at a spot: left/top/width in % of the slide, turned a little. */
const At = ({ x, y, w, r = 0, z = 1, children, className = '' }: { x: number; y: number; w?: number; r?: number; z?: number; children: ReactNode; className?: string }) => (
  <div className={`absolute ${className}`} style={{ left: `${x}%`, top: `${y}%`, width: w != null ? `${w}%` : undefined, transform: r ? `rotate(${r}deg)` : undefined, zIndex: z }}>
    {children}
  </div>
);

const Circle = ({ x, y, size, color }: { x: number; y: number; size: number; color: string }) => (
  <span aria-hidden="true" className="absolute rounded-full" style={{ left: `${x}%`, top: `${y}%`, width: `${size}%`, aspectRatio: '1', background: color }} />
);
const Block = ({ x, y, w, h, color, r = 0 }: { x: number; y: number; w: number; h: number; color: string; r?: number }) => (
  <span aria-hidden="true" className="absolute" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, background: color, transform: r ? `rotate(${r}deg)` : undefined }} />
);

/** A PULSE illustration, cut out (transparent background). */
const Art = ({ k, alt = '' }: { k: ArtKey; alt?: string }) => (
  <img src={ART[k]} alt={alt} aria-hidden={alt ? undefined : true} decoding="async" draggable={false} data-art={k} className="block h-auto w-full select-none" style={{ filter: 'drop-shadow(0 6px 0 rgba(23,20,15,.12))' }} />
);

/** Handwriting. */
const Note = ({ children, color = INK, size = 20, className = '' }: { children: ReactNode; color?: string; size?: number; className?: string }) => (
  <p className={`leading-[1.05] ${className}`} style={{ fontFamily: HAND, fontWeight: 700, fontSize: size, color }}>
    {children}
  </p>
);

/** A sticker: a label with a thick edge, a bit crooked. */
const Sticker = ({ children, bg = PAPER, fg = INK, r = -4 }: { children: ReactNode; bg?: string; fg?: string; r?: number }) => (
  <span className="inline-block whitespace-nowrap rounded-xl border-2 px-2.5 py-1 text-[12.5px] font-extrabold" style={{ background: bg, color: fg, borderColor: INK, transform: `rotate(${r}deg)`, boxShadow: `2px 3px 0 ${INK}` }}>
    {children}
  </span>
);

/** A strip of tape. */
const Tape = ({ x, y, r = -8, w = 26 }: { x: number; y: number; r?: number; w?: number }) => (
  <span aria-hidden="true" className="absolute z-[3] h-[14px]" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, background: 'rgba(245,225,216,.78)', transform: `rotate(${r}deg)`, boxShadow: '0 1px 2px rgba(0,0,0,.12)' }} />
);

/** Hand-drawn marks: a loop around something, a wobbly underline, an arrow. */
const Loop = ({ color = INK }: { color?: string }) => (
  <svg viewBox="0 0 200 90" className="pointer-events-none absolute -inset-x-[9%] -inset-y-[22%] h-[144%] w-[118%]" fill="none" aria-hidden="true">
    <path d="M18 52C14 24 70 8 118 10c48 2 78 18 72 40-6 26-62 36-112 34C34 82 8 66 22 40c8-16 40-26 74-28" stroke={color} strokeWidth="4" strokeLinecap="round" />
  </svg>
);
const Underline = ({ color = INK }: { color?: string }) => (
  <svg viewBox="0 0 200 16" className="block h-[10px] w-full" preserveAspectRatio="none" fill="none" aria-hidden="true">
    <path d="M3 10c30-6 52 2 80-2s60-6 112 0" stroke={color} strokeWidth="5" strokeLinecap="round" />
  </svg>
);
const Arrow = ({ color = INK, flip }: { color?: string; flip?: boolean }) => (
  <svg viewBox="0 0 80 60" className="block h-auto w-full" fill="none" aria-hidden="true" style={{ transform: flip ? 'scaleX(-1)' : undefined }}>
    <path d="M6 8c22 2 44 12 56 40" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
    <path d="M48 42l14 8 4-16" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
/** Tally marks, in fives, for "30 times". */
function Tally({ count, color = PAPER }: { count: number; color?: string }) {
  const groups = Math.min(8, Math.ceil(count / 5));
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1.5" aria-hidden="true">
      {Array.from({ length: groups }, (_, g) => {
        const inGroup = Math.min(5, count - g * 5);
        return (
          <svg key={g} viewBox="0 0 44 34" className="h-[24px] w-auto" fill="none">
            {Array.from({ length: Math.min(4, inGroup) }, (_, k) => (
              <path key={k} d={`M${6 + k * 9} ${4 + (k % 2)}l${k % 2 ? 1 : -1} 26`} stroke={color} strokeWidth="3" strokeLinecap="round" />
            ))}
            {inGroup === 5 && <path d="M2 24L42 8" stroke={color} strokeWidth="3" strokeLinecap="round" />}
          </svg>
        );
      })}
      {count > 40 && <span style={{ fontFamily: HAND, fontWeight: 700, color }}>…and more</span>}
    </div>
  );
}

const Mark = ({ color = INK }: { color?: string }) => (
  <span className="display text-[14px] tracking-tight" style={{ color }}>
    PULSE<span style={{ color: ORANGE }}>.</span>
  </span>
);

const times = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;

function Slide({ w, id, i, n, name }: { w: Wrapped; id: SlideId; i: number; n: number; name: string }) {
  if (id === 'open')
    return (
      <Frame bg={PAPER} i={i} n={n}>
        <Circle x={52} y={6} size={70} color={PINK} />
        <Block x={-6} y={58} w={52} h={30} color={COBALT} r={-4} />
        <At x={6} y={7} z={4}>
          <Mark />
        </At>
        <At x={7} y={13} w={86} z={4}>
          <p className="display text-[16px] leading-none tracking-tight">Your</p>
          <p className="display mt-1 text-[88px] leading-[.82] tracking-[-0.06em]">{w.year}</p>
          <div className="ml-[34%] mt-1 w-[60%] -rotate-3">
            <Note color={ORANGE_INK} size={40}>
              wrapped.
            </Note>
            <Underline color={ORANGE} />
          </div>
        </At>
        <At x={18} y={44} w={82} z={2}>
          <Art k="opener" />
        </At>
        <At x={6} y={84} w={50} z={5}>
          <p className="rounded-lg px-2 py-1.5 text-[12px] font-bold leading-snug" style={{ background: PAPER }}>
            {w.days} days. {w.logged.toLocaleString('en-IN')} things logged.
          </p>
        </At>
        {name && (
          <At x={50} y={41} r={5} z={5}>
            <Note size={17} className="whitespace-nowrap">
              made for {name} ✶
            </Note>
          </At>
        )}
        <At x={66} y={90} z={5}>
          <Sticker bg={ORANGE} r={-6}>
            tap →
          </Sticker>
        </At>
      </Frame>
    );
  if (id === 'top') {
    const top = w.top[0];
    return (
      <Frame bg={ORANGE} i={i} n={n}>
        <Circle x={-22} y={62} size={74} color={PINK} />
        <At x={7} y={8} w={80} z={3}>
          <Note size={20}>where your year went…</Note>
        </At>
        <At x={9} y={15} z={4}>
          <div className="relative inline-block px-1">
            <span className="display relative z-[1] text-[78px] leading-none tracking-tight">{top.pct}%</span>
            <Loop color={PAPER} />
          </div>
        </At>
        <At x={8} y={33} w={58} z={4}>
          <p className="display text-[19px] leading-[1.1] tracking-tight">went on {top.name.toLowerCase()}.</p>
        </At>
        {/* A receipt of the top five. */}
        <At x={8} y={44} w={54} r={-3} z={4}>
          <div className="relative px-3 pb-4 pt-3 font-mono text-[11px] font-bold" style={{ background: PAPER, color: INK, clipPath: 'polygon(0 0,100% 0,100% 94%,92% 100%,84% 94%,76% 100%,68% 94%,60% 100%,52% 94%,44% 100%,36% 94%,28% 100%,20% 94%,12% 100%,4% 94%,0 100%)' }}>
            <p className="text-center tracking-[.2em]">MY {w.year}</p>
            <p className="my-1.5 border-t-2 border-dashed" style={{ borderColor: INK }} />
            {w.top.map((t) => (
              <p key={t.category} className="flex justify-between gap-2 leading-[1.7]">
                <span className="truncate uppercase">{t.name}</span>
                <span>{t.pct}%</span>
              </p>
            ))}
            <p className="my-1.5 border-t-2 border-dashed" style={{ borderColor: INK }} />
            <p className="text-center opacity-70">rent &amp; bills not counted</p>
          </div>
        </At>
        <Tape x={20} y={42.5} r={-12} />
        <At x={50} y={50} w={56} z={3}>
          <Art k={w.topArt} />
        </At>
      </Frame>
    );
  }
  if (id === 'places') {
    const [first, ...rest] = w.places;
    return (
      <Frame bg={COBALT} i={i} n={n} light>
        <Circle x={46} y={56} size={78} color={ORANGE} />
        <At x={7} y={8} w={86} z={3}>
          <Note size={22} color={PAPER}>
            your ride or die:
          </Note>
        </At>
        <At x={7} y={14} w={88} z={3}>
          <p className="display break-words text-[44px] leading-[.95] tracking-tight">{first.name}</p>
        </At>
        <At x={7} y={30} w={60} z={3}>
          <Tally count={first.count} />
          <p className="mt-2 text-[14px] font-bold">{times(first.count)} this year. That’s loyalty.</p>
        </At>
        <At x={7} y={52} z={4}>
          <div className="flex flex-col items-start gap-2.5">
            {rest.map((p, k) => (
              <Sticker key={p.name} bg={k ? TINT : PAPER} r={k ? 3 : -3}>
                #{k + 2} {p.name} · {p.count}
              </Sticker>
            ))}
          </div>
        </At>
        <At x={34} y={52} w={70} z={3}>
          <Art k="ride" />
        </At>
      </Frame>
    );
  }
  if (id === 'months') {
    const peakI = w.peak ? MONTHS.indexOf(w.peak.month) : -1;
    const calmI = w.calm ? MONTHS.indexOf(w.calm.month) : -1;
    return (
      <Frame bg={PAPER} i={i} n={n}>
        <Block x={58} y={4} w={50} h={20} color={GREEN} r={6} />
        <At x={62} y={4} w={36} z={2}>
          <Art k="calendar" />
        </At>
        <At x={7} y={8} w={56} z={3}>
          <Note size={20}>month by month</Note>
          <p className="display mt-2 text-[25px] leading-[1.02] tracking-tight">{w.peak ? `${w.peak.month} went off.` : 'Every month, a mood.'}</p>
          {w.peak && w.peak.pctAbove > 0 && <p className="mt-1.5 text-[13px] font-semibold opacity-75">{w.peak.pctAbove}% above your usual month</p>}
        </At>
        <At x={7} y={44} w={86} z={3}>
          <div className="relative flex h-[160px] items-end gap-[5px]" role="img" aria-label="Everyday spending by month">
            {w.months.map((v, k) => (
              <div key={k} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span
                  className="w-full"
                  style={{
                    height: v == null ? 3 : `${Math.max(4, v * 100)}%`,
                    background: v == null ? 'rgba(23,20,15,.15)' : k === peakI ? ORANGE : k === calmI ? GREEN : INK,
                    borderRadius: '6px 6px 2px 2px',
                    transform: `rotate(${((k * 7) % 3) - 1}deg)`,
                  }}
                />
                <span className="text-[10px] font-extrabold opacity-70">{MONTHS[k][0]}</span>
              </div>
            ))}
          </div>
        </At>
        {peakI >= 0 && (
          // A hand-drawn arrow at the busiest month's bar, with a note.
          <At x={peakI > 2 ? 7 + ((peakI + 0.5) / 12) * 86 - 27 : 7 + ((peakI + 0.5) / 12) * 86 + 3} y={31} w={24} z={4}>
            <Note size={16} color={ORANGE_INK} className={`whitespace-nowrap ${peakI > 2 ? '' : 'text-right'}`}>
              this one!
            </Note>
            <Arrow color={ORANGE_INK} flip={peakI <= 2} />
          </At>
        )}
        {w.calm && (
          <At x={7} y={82} w={86} r={-2} z={4}>
            <Note size={20} color={GREEN}>
              {w.calm.month} = your calm era ({w.calm.pctBelow}% below usual)
            </Note>
          </At>
        )}
      </Frame>
    );
  }
  if (id === 'habits')
    return (
      <Frame bg={GREEN} i={i} n={n} light>
        <Circle x={40} y={58} size={80} color={PINK} />
        <At x={7} y={8} w={80} z={3}>
          <Note size={22} color={PAPER}>
            your habits, exposed
          </Note>
          <p className="display mt-1 text-[26px] leading-[1.02] tracking-tight">{w.noSpendDays >= w.days * 0.3 || w.bestStreak >= 21 ? 'Lowkey disciplined.' : 'Chaotic, but trying.'}</p>
        </At>
        <At x={7} y={27} w={46} r={-4} z={4}>
          <div className="px-3 pb-3 pt-4" style={{ background: PAPER, color: INK, boxShadow: '3px 4px 0 rgba(23,20,15,.35)' }}>
            <p className="display text-[34px] leading-none">{w.noSpendDays}</p>
            <p className="mt-1 text-[12px] font-bold">no-spend days</p>
          </div>
        </At>
        <Tape x={14} y={25.5} r={-10} w={22} />
        <At x={52} y={31} w={42} r={5} z={4}>
          <div className="px-3 pb-3 pt-4" style={{ background: TINT, color: INK, boxShadow: '3px 4px 0 rgba(23,20,15,.35)' }}>
            <p className="display text-[34px] leading-none" style={{ color: ORANGE_INK }}>
              {w.bestStreak}
            </p>
            <p className="mt-1 text-[12px] font-bold">day streak, best</p>
          </div>
        </At>
        <Tape x={64} y={29.5} r={8} w={20} />
        {w.spendiestDay && (
          <At x={7} y={50} w={50} r={-2} z={4}>
            <Note size={19} color={PAPER}>
              {w.spendiestDay} hit different. Your spendiest day.
            </Note>
          </At>
        )}
        <At x={34} y={56} w={70} z={3}>
          {/* The Zen Monk's own picture is saved for the personality slide. */}
          <Art k={w.persona.art === 'zen' ? 'grinder' : 'zen'} />
        </At>
      </Frame>
    );
  if (id === 'wins') {
    const wins: { big: string; small: string }[] = [];
    if (w.savedPct >= 5) wins.push({ big: `${w.savedPct}%`, small: 'of what came in, saved or invested' });
    if (w.plansDone > 0) wins.push({ big: String(w.plansDone), small: `${w.plansDone === 1 ? 'plan' : 'plans'} done and dusted` });
    if (w.gullaks > 0) wins.push({ big: String(w.gullaks), small: `${w.gullaks === 1 ? 'gullak' : 'gullaks'} smashed` });
    if (w.splitPeople > 0) wins.push({ big: String(w.splitPeople), small: `${w.splitPeople === 1 ? 'friend' : 'friends'} you split with, zero drama` });
    if (!wins.length) wins.push({ big: String(w.days), small: 'days of knowing where your money went' });
    return (
      <Frame bg={INK} i={i} n={n} light>
        <Block x={52} y={50} w={60} h={46} color={COBALT} r={-5} />
        <At x={7} y={8} w={86} z={3}>
          <Note size={22} color={ORANGE}>
            the Ws, in writing
          </Note>
        </At>
        <At x={7} y={15} w={62} z={4}>
          <div className="flex flex-col gap-3">
            {wins.slice(0, 3).map((x, k) => (
              <div key={x.small} style={{ transform: `rotate(${k % 2 ? 2 : -2}deg)` }}>
                <span className="display inline-block rounded-md px-2 py-0.5 text-[30px] leading-none" style={{ background: k === 0 ? ORANGE : PAPER, color: INK }}>
                  {x.big}
                </span>
                <p className="mt-1 text-[13px] font-semibold leading-snug opacity-90">{x.small}</p>
              </div>
            ))}
          </div>
        </At>
        <At x={36} y={50} w={68} z={3}>
          <Art k="trophy" />
        </At>
        <At x={6} y={88} z={5}>
          <Sticker bg={PAPER} r={-5}>
            big year energy
          </Sticker>
        </At>
      </Frame>
    );
  }
  return (
    <Frame bg={PINK} i={i} n={n}>
      <Circle x={8} y={22} size={84} color={PAPER} />
      <At x={7} y={8} w={86} z={3}>
        <Note size={22}>your money personality is…</Note>
      </At>
      <At x={14} y={24} w={72} z={3}>
        <Art k={w.persona.art} />
      </At>
      <At x={6} y={66} w={88} z={4}>
        <p className="display text-[34px] leading-[.95] tracking-tight">{w.persona.name}</p>
        <p className="mt-2.5 text-[14px] font-semibold leading-snug">{w.persona.line}</p>
      </At>
      <At x={64} y={20} z={5}>
        <span className="grid h-[72px] w-[72px] place-items-center rounded-full border-[3px] text-center text-[10px] font-extrabold uppercase leading-tight tracking-wide" style={{ borderColor: INK, background: ORANGE, transform: 'rotate(12deg)' }}>
          certified
          <br />
          {w.year}
        </span>
      </At>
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

  // Fetch this person's pictures up front, so no slide pops in late.
  useEffect(() => {
    for (const k of new Set<ArtKey>(['opener', w.topArt, 'ride', 'calendar', w.persona.art === 'zen' ? 'grinder' : 'zen', 'trophy', w.persona.art])) new Image().src = ART[k];
  }, [w.topArt, w.persona.art]);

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
    void ensureFonts().then(() => (alive && canvas.current ? drawWrappedCard(canvas.current, w) : undefined));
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
          <Slide w={w} id={slides[i]} i={i} n={n} name={(state.user.name ?? '').trim().split(/\s+/)[0].slice(0, 14)} />
        ) : (
          <div className="relative h-full w-full" style={{ background: PAPER }}>
            <canvas ref={canvas} data-testid="wrapped-card" width={1080} height={1920} className="h-full w-full" aria-label={`Share card: ${w.year} wrapped. ${w.persona.name}. ${w.chips.join(', ')}`} role="img" />
            <Bars i={i} n={n} />
          </div>
        )}
        {/* Tap zones: left goes back, right goes on. */}
        {i > 0 && <button type="button" aria-label="Previous slide" className="absolute inset-y-0 left-0 z-30 w-[32%]" onClick={() => setI(i - 1)} />}
        {i < n - 1 && <button type="button" aria-label="Next slide" className="absolute inset-y-0 right-0 z-30 w-[68%]" onClick={() => setI(i + 1)} />}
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
    <section data-testid="wrapped-offer" aria-label="PULSE Wrapped" className="relative overflow-hidden rounded-3xl" style={{ background: ORANGE, color: INK }}>
      <span aria-hidden="true" className="absolute -right-8 -top-10 h-40 w-40 rounded-full" style={{ background: PINK }} />
      <span aria-hidden="true" className="absolute -bottom-6 right-16 h-20 w-24 rotate-6" style={{ background: COBALT }} />
      <img src={ART.opener} alt="" aria-hidden="true" decoding="async" className="absolute -bottom-3 right-0 h-[118%] w-auto max-w-[46%] object-contain object-bottom" />
      <div className="relative max-w-[62%] p-4">
        <p className="leading-none" style={{ fontFamily: HAND, fontWeight: 700, fontSize: 18 }}>
          psst… it’s here
        </p>
        <p className="display mt-1.5 text-[20px] leading-[1.02] tracking-tight">Your {p.year} Wrapped</p>
        <button type="button" className="mt-3 rounded-full border-2 px-3.5 py-1.5 text-[13px] font-extrabold" style={{ background: PAPER, borderColor: INK, boxShadow: `2px 3px 0 ${INK}` }} onClick={() => ui.openSheet({ type: 'wrapped', year: p.year })}>
          Unwrap it →
        </button>
      </div>
      <button type="button" aria-label="Not now" className="tap absolute right-1.5 top-1.5 z-10 grid h-9 w-9 place-items-center rounded-full" style={{ background: 'rgba(255,251,244,.85)' }} onClick={() => store.updateSettings({ wrappedSeen: String(p.year) })}>
        <Icon name="x" size={16} />
      </button>
    </section>
  );
}
