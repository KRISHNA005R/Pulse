// PULSE Wrapped share card, drawn on a canvas so the preview is exactly the PNG that gets shared.
// The same hand-made collage as the slides: paper with print grain, bold shapes, the person's
// money-personality illustration cut out on top, handwriting, and stickers. Story size (1080 × 1920).
// No rupee amounts, ever.
import { BRAND } from './brand';
import { font, rng, rr, spacing, wordmark } from './cardArt';
import type { Wrapped } from './wrapped';
import { ART } from './wrappedArtFiles';

const W = 1080;
const H = 1920;
const INK = '#17140F';
const PAPER = '#FFFBF4';
const ORANGE = '#EC5B2B';
const ORANGE_INK = '#AD431F';
const PINK = '#F72AA3';
const COBALT = '#0B3DE6';
const TINT = '#F5E1D8';
const HAND = "Kalam, 'Comic Sans MS', cursive";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** A sticker: thick ink edge, offset shadow, turned a little. Returns its width. */
function sticker(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, rot: number, bg: string, measureOnly = false): number {
  font(ctx, 800, 46, BRAND.body);
  const w = ctx.measureText(text).width + 64;
  const h = 100;
  if (measureOnly) return w;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((rot * Math.PI) / 180);
  rr(ctx, -w / 2 + 7, -h / 2 + 9, w, h, 26);
  ctx.fillStyle = INK;
  ctx.fill();
  rr(ctx, -w / 2, -h / 2, w, h, 26);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 3);
  ctx.restore();
  return w;
}

/** A wobbly hand-drawn underline. */
function underline(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y + 8);
  ctx.bezierCurveTo(x + w * 0.25, y - 8, x + w * 0.45, y + 14, x + w * 0.65, y + 2);
  ctx.bezierCurveTo(x + w * 0.8, y - 6, x + w * 0.92, y + 4, x + w, y);
  ctx.stroke();
  ctx.restore();
}

export async function drawWrappedCard(canvas: HTMLCanvasElement, w: Wrapped) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  try {
    await document.fonts.load(`700 80px Kalam`);
  } catch {
    /* falls back to another hand font */
  }
  const art = await loadImage(ART[w.persona.art]);

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  // Shapes, like the illustrations sit on.
  ctx.fillStyle = PINK;
  ctx.beginPath();
  ctx.arc(860, 760, 400, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(250, 1330);
  ctx.rotate((-5 * Math.PI) / 180);
  ctx.fillStyle = COBALT;
  ctx.fillRect(-330, -150, 560, 330);
  ctx.restore();

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  // A handwritten line, then the year, huge.
  ctx.fillStyle = INK;
  ctx.font = `700 64px ${HAND}`;
  ctx.fillText('my year on PULSE,', 84, 190);
  font(ctx, 800, 300, BRAND.display);
  spacing(ctx, -18);
  ctx.fillText(String(w.year), 64, 470);
  spacing(ctx, 0);
  ctx.save();
  ctx.translate(470, 590);
  ctx.rotate((-4 * Math.PI) / 180);
  ctx.fillStyle = ORANGE_INK;
  ctx.font = `700 120px ${HAND}`;
  ctx.fillText('wrapped.', 0, 0);
  underline(ctx, 6, 34, 440, ORANGE);
  ctx.restore();

  // The money-personality picture, cut out, over the pink circle.
  if (art) {
    const s = Math.min(700 / art.width, 760 / art.height);
    const dw = art.width * s;
    const dh = art.height * s;
    ctx.save();
    ctx.shadowColor = 'rgba(23,20,15,.14)';
    ctx.shadowOffsetY = 14;
    ctx.drawImage(art, W - dw - 40, 1350 - dh, dw, dh);
    ctx.restore();
  }

  // "turns out I'm…" + the personality, on a paper label with tape.
  ctx.save();
  ctx.translate(80, 1180);
  ctx.rotate((-2 * Math.PI) / 180);
  let ns = 70;
  font(ctx, 800, ns, BRAND.display);
  while (ctx.measureText(w.persona.name).width > 800 && ns > 40) {
    ns -= 4;
    font(ctx, 800, ns, BRAND.display);
  }
  const labelW = Math.max(520, ctx.measureText(w.persona.name).width + 80);
  ctx.fillStyle = PAPER;
  ctx.shadowColor = 'rgba(23,20,15,.25)';
  ctx.shadowOffsetX = 8;
  ctx.shadowOffsetY = 10;
  ctx.fillRect(0, 0, labelW, 200);
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = ORANGE_INK;
  ctx.font = `700 50px ${HAND}`;
  ctx.fillText('turns out I’m…', 40, 70);
  ctx.fillStyle = INK;
  font(ctx, 800, ns, BRAND.display);
  spacing(ctx, -2);
  ctx.fillText(w.persona.name, 40, 162);
  spacing(ctx, 0);
  ctx.fillStyle = 'rgba(245,225,216,.85)';
  ctx.translate(labelW / 2 - 90, -18);
  ctx.rotate((-6 * Math.PI) / 180);
  ctx.fillRect(0, 0, 180, 42);
  ctx.restore();

  // Stickers, in rows, each a little crooked.
  const chips = w.chips.slice(0, 4);
  const colors = [ORANGE, TINT, PAPER, ORANGE];
  const rots = [-3, 2, -2, 3];
  let x = 84;
  let y = 1440;
  chips.forEach((c, k) => {
    const cw = sticker(ctx, c, 0, 0, 0, PAPER, true);
    if (x + cw > W - 70 && x > 84) {
      x = 84;
      y += 128;
    }
    if (y > 1600) return;
    sticker(ctx, c, x, y, rots[k], colors[k]);
    x += cw + 26;
  });

  // Print grain over everything.
  const rand = rng(w.year * 31 + w.chips.join('').length);
  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = INK;
  for (let i = 0; i < 26000; i++) ctx.fillRect(rand() * W, rand() * H, 2, 2);
  ctx.restore();

  // Signature line: PULSE and the address.
  ctx.fillStyle = INK;
  ctx.fillRect(84, 1768, W - 168, 4);
  wordmark(ctx, 84, 1852, 56, INK, 'left', ORANGE);
  ctx.fillStyle = INK;
  font(ctx, 700, 36, BRAND.body);
  ctx.textAlign = 'right';
  ctx.fillText('pulsemoney.in', W - 84, 1844);
}
