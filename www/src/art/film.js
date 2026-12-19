// Old-film finish drawn over everything: grain, a rare scratch, a breath of
// flicker and a vignette. Deliberately subtle: the picture must read as
// clean, with only a hint of projector. The "nickelodeon" filter is the one
// deliberately worn print.
import { PALETTE as C } from "./palette.js";
import { CONFIG } from "../config.js";

const W = CONFIG.width;
const H = CONFIG.height;

// Projection-booth film filters, unlocked with film reels:
//   standard     fine grain, a soft corner vignette, a whisper of flicker
//                and a rare hairline scratch
//   clean        lighter still: half the grain and vignette, nothing else
//   nickelodeon  a worn print: heavy grain, dust, frame-line weave, flicker
//   iris         a round iris around the action, like a silent-film close-up
export const FILTERS = [
  { id: "standard", name: "STANDARD", reels: 0 },
  { id: "clean", name: "CLEAN PRINT", reels: 0 },
  { id: "nickelodeon", name: "NICKELODEON", reels: 5 },
  { id: "iris", name: "IRIS", reels: 10 },
];

// Strength of each effect per filter.
//   grain     opacity of the grain tile
//   vignette  opacity of the vignette layer (its corners are 0.30 dark)
//   flicker   peak brightness change, as a fraction (0.012 = +/-1.2%)
//   scratch   chance per second that a scratch appears; max at once
const LOOKS = {
  standard: { grain: 0.05, vignette: 1, flicker: 0.012, scratch: 0.1, scratches: 1 },
  clean: { grain: 0.025, vignette: 0.5, flicker: 0, scratch: 0, scratches: 0 },
  nickelodeon: { grain: 0.26, vignette: 1, flicker: 0.055, scratch: 5, scratches: 4, worn: true },
  iris: { grain: 0.05, vignette: 0, flicker: 0.012, scratch: 0.1, scratches: 1 },
};

// The two vignettes, as makeVignette(clear, max, power).
//   soft   standard and clean: only the outer corners darken. The left and
//          right edges of the frame, where the next ledge comes into view,
//          and everything else inside the oval that touches the frame's
//          edges, stay as painted.
//   worn   the nickelodeon's heavy, early falloff.
const VIGNETTE = {
  soft: [1, 0.3, 4],
  worn: [0.35, 0.62, 2],
};

const GRAIN = 256;

// Palette colours as numbers, for pixel data and translucent stops.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const INK = rgb(C.ink);
const PAPER = rgb(C.paper);

let fineTile = null;
let wornTile = null;
let finePattern = null;
let wornPattern = null;
let patternCtx = null;
let softVignette = null;
let wornVignette = null;
let irisMask = null;
let scratches = [];
let dust = [];
let grainX = 0;
let grainY = 0;
let grainT = 0;
let flick = 0;

// Fine, low-contrast grain: every pixel a faint lighter or darker speck, so
// the tile reads as an even tooth rather than as dirt.
function makeFineGrain() {
  const c = document.createElement("canvas");
  c.width = c.height = GRAIN;
  const g = c.getContext("2d");
  const img = g.createImageData(GRAIN, GRAIN);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.random() + Math.random() - 1; // -1..1, mostly near 0
    const col = v < 0 ? INK : PAPER;
    d[i] = col[0];
    d[i + 1] = col[1];
    d[i + 2] = col[2];
    d[i + 3] = Math.abs(v) * 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Coarse specks for the worn print.
function makeWornGrain() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = Math.random() < 0.5 ? C.ink : C.paper;
    g.globalAlpha = 0.25 + Math.random() * 0.6;
    const s = Math.random() < 0.85 ? 1 : 2;
    g.fillRect((Math.random() * 128) | 0, (Math.random() * 128) | 0, s, s);
  }
  return c;
}

// Corner vignette on a half-size canvas.
//   clear   how far out the picture stays untouched, as a fraction of the
//           way from the centre to the frame's edges: 1 is the oval that
//           just touches all four edges, which leaves only the corners
//   max     how dark the very corners get
//   power   how late the darkness gathers on the way out to a corner: 2 is
//           an even falloff, 4 keeps nearly all of it in the corner itself
function makeVignette(clear, max, power) {
  const c = document.createElement("canvas");
  c.width = W / 2;
  c.height = H / 2;
  const g = c.getContext("2d");
  // Work in a space where the frame is a 2 x 2 square, so the falloff
  // follows the frame's shape and reaches every corner at the same strength.
  g.translate(W / 4, H / 4);
  g.scale(W / 4, H / 4);
  const corner = Math.SQRT2;
  const grad = g.createRadialGradient(0, 0, clear, 0, 0, corner);
  const stops = 24;
  for (let i = 0; i <= stops; i++) {
    const u = i / stops;
    grad.addColorStop(u, `rgba(${INK},${(max * u ** power).toFixed(4)})`);
  }
  g.fillStyle = grad;
  g.fillRect(-1, -1, 2, 2);
  return c;
}

function makeIris() {
  const c = document.createElement("canvas");
  c.width = W / 2;
  c.height = H / 2;
  const g = c.getContext("2d");
  g.fillStyle = C.ink;
  g.fillRect(0, 0, W / 2, H / 2);
  g.globalCompositeOperation = "destination-out";
  g.save();
  g.translate(W / 4, H / 4);
  g.scale(1, (H / W) * 1.32);
  const grad = g.createRadialGradient(0, 0, W * 0.2, 0, 0, W * 0.27);
  // Only the alpha matters here: this gradient erases the mask.
  grad.addColorStop(0, `rgba(${INK},1)`);
  grad.addColorStop(1, `rgba(${INK},0)`);
  g.fillStyle = grad;
  g.fillRect(-W / 2, -W / 2, W, W);
  g.restore();
  return c;
}

// The iris mask goes over the picture but under the HUD, so it never hides
// the controls.
export function drawIris(ctx, filter) {
  if (filter !== "iris") return;
  if (!irisMask) irisMask = makeIris();
  ctx.drawImage(irisMask, 0, 0, W, H);
}

// Draw the film finish over the finished frame. Call it last, once per
// frame, with the frame time `dt` (seconds) and the chosen filter id.
export function drawFilm(ctx, dt, filter = "standard") {
  const f = CONFIG.film;
  const look = LOOKS[filter] ?? LOOKS.standard;
  const worn = !!look.worn;

  if (f.grain && look.grain > 0) {
    if (patternCtx !== ctx) {
      finePattern = wornPattern = null;
      patternCtx = ctx;
    }
    let pattern;
    if (worn) {
      if (!wornTile) wornTile = makeWornGrain();
      if (!wornPattern) wornPattern = ctx.createPattern(wornTile, "repeat");
      pattern = wornPattern;
    } else {
      if (!fineTile) fineTile = makeFineGrain();
      if (!finePattern) finePattern = ctx.createPattern(fineTile, "repeat");
      pattern = finePattern;
    }
    // Film runs at 24 frames a second: hold each grain frame that long, so
    // the grain shimmers instead of buzzing.
    grainT -= dt;
    if (grainT <= 0) {
      grainT = 1 / 24;
      grainX = (Math.random() * GRAIN) | 0;
      grainY = (Math.random() * GRAIN) | 0;
    }
    ctx.save();
    ctx.globalAlpha = look.grain;
    ctx.fillStyle = pattern;
    if (worn) {
      ctx.translate(-grainX, -grainY);
      ctx.fillRect(0, 0, W + GRAIN, H + GRAIN);
    } else {
      // The fine grain is laid in device pixels, so it stays fine on
      // high-density screens instead of being scaled up into blotches.
      const k = ctx.getTransform().a || 1;
      const px = k >= 2.5 ? 2 : 1;
      ctx.setTransform(px, 0, 0, px, -grainX * px, -grainY * px);
      ctx.fillRect(0, 0, (W * k) / px + GRAIN, (H * k) / px + GRAIN);
    }
    ctx.restore();
  }

  if (f.scratches && look.scratches > 0) {
    scratches = scratches.filter((s) => (s.life -= dt) > 0);
    if (scratches.length < look.scratches && Math.random() < dt * look.scratch) {
      scratches.push(
        worn
          ? { x: Math.random() * W, life: 0.05 + Math.random() * 0.15, light: Math.random() < 0.6, w: 1 + Math.random() * 1.5, a: 0.5 }
          : { x: Math.random() * W, life: 0.04 + Math.random() * 0.08, light: true, w: 1, a: 0.22 },
      );
    }
    for (const s of scratches) {
      s.x += (Math.random() - 0.5) * (worn ? 3 : 1);
      ctx.globalAlpha = s.a;
      ctx.fillStyle = s.light ? C.paper : C.ink;
      ctx.fillRect(s.x, 0, s.w, H);
    }
    ctx.globalAlpha = 1;
  }

  if (worn) {
    // Dust and hairs on the gate, and the frame line weaving at the top.
    dust = dust.filter((d) => (d.life -= dt) > 0);
    if (Math.random() < dt * 10) dust.push({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 3, life: 0.04 + Math.random() * 0.08, hair: Math.random() < 0.2, a: Math.random() * 6 });
    ctx.fillStyle = C.ink;
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.7;
    for (const d of dust) {
      if (d.hair) {
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.quadraticCurveTo(d.x + Math.cos(d.a) * 20, d.y + Math.sin(d.a) * 20, d.x + 30, d.y + 12);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    const weave = 6 + Math.sin(performance.now() / 700) * 4 + Math.random() * 2;
    ctx.fillStyle = C.ink;
    ctx.fillRect(0, 0, W, weave);
  }

  if (f.flicker && look.flicker > 0) {
    // A slow random walk, not per-frame noise: the lamp breathes.
    flick += ((Math.random() * 2 - 1) * look.flicker - flick) * (worn ? 0.9 : 0.35);
    ctx.globalAlpha = Math.abs(flick);
    ctx.fillStyle = flick > 0 ? C.paper : C.ink;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  if (f.vignette && look.vignette > 0) {
    if (worn && !wornVignette) wornVignette = makeVignette(...VIGNETTE.worn);
    if (!worn && !softVignette) softVignette = makeVignette(...VIGNETTE.soft);
    ctx.globalAlpha = look.vignette;
    ctx.drawImage(worn ? wornVignette : softVignette, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }
}
