// PULSE Wrapped share card, drawn on a canvas so the preview is exactly the PNG that gets shared.
// Flat brand colours (no gradients): a Persimmon poster with a huge year, the money personality and
// the year in chips. Story size (1080 × 1920). No rupee amounts, ever.
import { BRAND } from './brand';
import { font, rr, spacing, wordmark } from './cardArt';
import type { Wrapped } from './wrapped';

const W = 1080;
const H = 1920;
const INK = '#17140F';
const PAPER = '#FFFBF4';
const ORANGE = '#EC5B2B';

/** The biggest size (from start down) at which text fits maxW. */
function fitSize(ctx: CanvasRenderingContext2D, text: string, weight: number, start: number, fam: string, maxW: number, min = 40) {
  let s = start;
  font(ctx, weight, s, fam);
  while (ctx.measureText(text).width > maxW && s > min) {
    s -= 4;
    font(ctx, weight, s, fam);
  }
  return s;
}

export function drawWrappedCard(canvas: HTMLCanvasElement, w: Wrapped) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, 0, W, H);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  font(ctx, 800, 34, BRAND.body);
  spacing(ctx, 7);
  ctx.fillText(`MY ${w.year} ON PULSE`, 96, 190);
  spacing(ctx, 0);

  // The year, as big as it goes, and "wrapped."
  const yearSize = fitSize(ctx, String(w.year), 800, 330, BRAND.display, W - 170);
  spacing(ctx, -yearSize * 0.04);
  ctx.fillText(String(w.year), 80, 190 + yearSize * 1.02);
  spacing(ctx, 0);
  ctx.fillStyle = PAPER;
  font(ctx, 800, 120, BRAND.display);
  spacing(ctx, -4);
  ctx.fillText('wrapped.', 86, 190 + yearSize * 1.02 + 130);
  spacing(ctx, 0);

  const base = 190 + yearSize * 1.02 + 130;

  // The personality and its line, on an Ink block.
  const py = base + 130;
  font(ctx, 600, 40, BRAND.body);
  const words = w.persona.line.split(' ');
  const lines: string[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last && ctx.measureText(`${last} ${word}`).width <= W - 272) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const ph = 82 + 110 + lines.length * 54 + 40;
  rr(ctx, 80, py, W - 160, ph, 56);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.fillStyle = '#F18460';
  font(ctx, 800, 30, BRAND.body);
  spacing(ctx, 6);
  ctx.fillText('MONEY PERSONALITY', 136, py + 82);
  spacing(ctx, 0);
  ctx.fillStyle = PAPER;
  const name = `${w.persona.name} ${w.persona.emoji}`;
  const ns = fitSize(ctx, name, 800, 84, BRAND.display, W - 272, 44);
  spacing(ctx, -ns * 0.03);
  ctx.fillText(name, 136, py + 82 + 100);
  spacing(ctx, 0);
  ctx.fillStyle = 'rgba(255,251,244,0.82)';
  font(ctx, 600, 40, BRAND.body);
  lines.forEach((l, k) => ctx.fillText(l, 136, py + 82 + 100 + 70 + k * 54));

  // Chips (all but the personality, which has its own block), in rows.
  const chips = w.chips.slice(1);
  font(ctx, 800, 44, BRAND.body);
  const padX = 38;
  const ch = 104;
  const gap = 18;
  const widths = chips.map((c) => ctx.measureText(c).width + padX * 2);
  let x = 80;
  let y = py + ph + 40;
  for (let i = 0; i < chips.length; i++) {
    if (x + widths[i] > W - 80 && x > 80) {
      x = 80;
      y += ch + gap;
    }
    if (y + ch > 1460) break;
    rr(ctx, x, y, widths[i], ch, ch / 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.fillText(chips[i], x + widths[i] / 2, y + ch / 2 + 16);
    ctx.textAlign = 'left';
    x += widths[i] + gap;
  }

  // The PULSE dot, blown up, in the bottom corner.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(W - 150, 1580, 104, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  ctx.arc(W - 150, 1580, 34, 0, Math.PI * 2);
  ctx.fill();

  // Bottom bar: PULSE and the address.
  rr(ctx, 80, 1712, W - 160, 128, 64);
  ctx.fillStyle = INK;
  ctx.fill();
  wordmark(ctx, 134, 1797, 58, PAPER, 'left', ORANGE);
  ctx.fillStyle = 'rgba(255,251,244,0.9)';
  font(ctx, 700, 34, BRAND.body);
  ctx.textAlign = 'right';
  ctx.fillText('pulsemoney.in', W - 134, 1789);
}
