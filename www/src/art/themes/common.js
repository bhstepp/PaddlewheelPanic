// Shared painting helpers for zone themes: tiled parallax layers, skies,
// suns, clouds, birds, rock and tree shapes, and drifting mist. All in the
// kit's finish (see ../ink.js): flat tones, one crisp shadow shape, clean
// uniform lines, no texture.
import { PALETTE as C } from "../palette.js";
import { CONFIG } from "../../config.js";
import { TAU, LINE, rng, makeLayer, wash, paperTexture, roughStroke, shape, cel, inkBehind, mix, alpha, darker } from "../ink.js";

export const W = CONFIG.width;
export const H = CONFIG.height;

export function line(ctx, color, w) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

export function periodic(x, period, terms) {
  let y = 0;
  for (const [amp, k, ph] of terms) y += amp * Math.sin((x / period) * TAU * k + ph);
  return y;
}

// Draw a horizontally repeating layer at a parallax offset.
export function tile(ctx, lay, offset, y) {
  const w = lay.w;
  let x = -(((offset % w) + w) % w);
  for (; x < W; x += w) ctx.drawImage(lay.canvas, x, y, w, lay.h);
}

// A clean vertical-gradient sky, W wide and h tall. stops: [[0, color], ...]
// from the top down; keep them light (silver at the top to paper at the
// horizon is the house sky). `extra(ctx)` paints a sun or moon on it: see
// sunDisc(). No texture; `seed` is unused and kept for old calls.
export function paintSky(res, h, stops, seed = 7, extra = null) {
  const lay = makeLayer(W, h, res);
  const { ctx } = lay;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [k, c] of stops) g.addColorStop(k, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, h);
  extra?.(ctx);
  return lay;
}

// A big clean sun or moon: a flat disc with one faint ring around it.
//   fill   disc colour (default paper)
//   ring   false for no ring
export function sunDisc(ctx, x, y, r, { fill = C.paper, ring = true } = {}) {
  if (ring) {
    ctx.save();
    ctx.strokeStyle = alpha(fill, 0.35);
    ctx.lineWidth = Math.max(3, r * 0.16);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.38, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// A chunky cartoon cloud on a 440 x 200 layer (drawClouds places it): a
// few big round lobes on a flat-bottomed slab, a paper body and a flat belly
// with a crisp scalloped edge.
//   fill    body colour (default paper)
//   belly   flat underside colour (default silver)
//   ink     outline colour, or null for none (default: a thin pale line
//           that just lifts the cloud off a light sky)
//   lw      outline width (default LINE.back)
export function paintCloud(res, seed, { fill = C.paper, belly = C.silver, ink = mix(C.silver, C.ash, 0.55), lw = LINE.back } = {}) {
  const lay = makeLayer(440, 200, res);
  const { ctx } = lay;
  const r = rng(seed);
  const base = 158; // the flat bottom
  const rb = 24; // corner radius of the slab the lobes sit on
  const x0 = 66;
  const x1 = 374;
  const n = 4 + Math.floor(r() * 2);
  const lobes = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const arch = Math.sin(u * Math.PI);
    const rad = 30 + arch * (20 + r() * 12) + r() * 6;
    // Each lobe's bottom stays inside the slab, so the union has no notches.
    const lift = rad - rb + r() * (rb - 12);
    lobes.push([x0 + rb + 10 + u * (x1 - x0 - 2 * rb - 20) + (r() - 0.5) * 14, base - rb - lift, rad]);
  }
  const outline = new Path2D();
  const lit = new Path2D();
  const slab = (p, dy) => {
    p.moveTo(x0 + rb, base - 2 * rb + dy);
    p.arcTo(x1, base - 2 * rb + dy, x1, base + dy, rb);
    p.arcTo(x1, base + dy, x0, base + dy, rb);
    p.arcTo(x0, base + dy, x0, base - 2 * rb + dy, rb);
    p.arcTo(x0, base - 2 * rb + dy, x1, base - 2 * rb + dy, rb);
    p.closePath();
  };
  slab(outline, 0);
  slab(lit, -15);
  for (const [x, y, rad] of lobes) {
    outline.moveTo(x + rad, y);
    outline.arc(x, y, rad, 0, TAU);
    lit.moveTo(x + rad - 3, y - 9);
    lit.arc(x - 3, y - 9, rad, 0, TAU);
  }
  if (ink && lw > 0) inkBehind(ctx, outline, lw, ink);
  // Belly first, then the lit body over it: the belly keeps a crisp edge
  // that dips under each lobe.
  ctx.fillStyle = belly;
  ctx.fill(outline);
  ctx.save();
  ctx.clip(outline);
  ctx.fillStyle = fill;
  ctx.fill(lit);
  ctx.restore();
  return lay;
}

// Drifting clouds that squash on the beat. `clouds` are paintCloud() layers.
export function drawClouds(ctx, clouds, camX, g, { y0 = 10, spread = 120, speed = 7 } = {}) {
  const span = 1300;
  const off = camX * 0.05 + g.time * speed;
  for (let i = -1; i < 3; i++) {
    const cell = Math.floor(off / span) + i;
    const hsh = Math.abs(Math.sin(cell * 91.7)) % 1;
    const cx = cell * span - off + hsh * 600;
    const cy = y0 + ((hsh * 7.3) % 1) * spread;
    const sc = 0.7 + ((hsh * 3.1) % 1) * 0.45;
    const k = 1 + g.beat * 0.05;
    const cl = clouds[((cell % clouds.length) + clouds.length) % clouds.length];
    ctx.save();
    ctx.translate(cx + 220 * sc, cy + 160 * sc);
    ctx.scale(sc * k, sc / k);
    ctx.drawImage(cl.canvas, -220, -160, cl.w, cl.h);
    ctx.restore();
  }
}

// A rounded union of lobes (rocks, stones, bushes, piles) drawn as one
// object: one outline around the whole silhouette, a flat fill and one
// crisp shadow shape on the lower right.
//   lobes   [[x, y, rx, ry], ...]
//   fill    flat colour (default silver)
//   ink, lw outline colour and width. The default is a background line
//           (slate, 1.6 px); lw 0 = no outline. On the playfield pass
//           ink: C.ink, lw: LINE.prop.
//   shade   the shadow: a colour, `true` (next darker tone), a number
//           0..1 (how far the fill leans toward ink; default 0.38), or
//           0 / null for none
// Returns the Path2D of the silhouette.
export function blob(ctx, lobes, { fill = C.silver, ink = C.slate, lw = 1.6, shade = 0.38 } = {}) {
  const p = shape.lobes(lobes);
  if (lw > 0) inkBehind(ctx, p, lw, ink);
  const tone = typeof shade === "number" ? (shade > 0 ? mix(fill, C.ink, shade * 0.6) : null) : shade;
  cel(ctx, p, { fill, shade: tone, amount: 0.2 });
  return p;
}

// A cartoon pine: one silhouette of three rounded tiers on a short trunk,
// flat fill, the right half one tone darker.
//   x, base, h   centre x, ground y and height
//   fill         flat colour (default slate). Far trees: use a pale tone.
//   ink, lw      outline colour and width. Default lw 0 (no outline), which
//                is right for backgrounds and silhouettes.
//   shade        colour of the darker half, `true` (default: a little
//                darker than `fill`), or null for a flat tree
export function pine(ctx, x, base, h, r, { fill = C.slate, ink = C.ink, lw = 0, shade = true } = {}) {
  const trunk = shape.rect(x - h * 0.035, base - h * 0.17, h * 0.07, h * 0.17);
  const tree = new Path2D();
  for (let i = 0; i < 3; i++) {
    const tb = base - h * 0.14 - i * h * 0.25;
    const tw = h * (0.3 - i * 0.075);
    const th = h * 0.36;
    tree.moveTo(x - tw, tb);
    tree.quadraticCurveTo(x - tw * 0.3, tb - th * 0.42, x, tb - th);
    tree.quadraticCurveTo(x + tw * 0.3, tb - th * 0.42, x + tw, tb);
    tree.quadraticCurveTo(x, tb + th * 0.14, x - tw, tb);
    tree.closePath();
  }
  if (lw > 0) {
    inkBehind(ctx, trunk, lw, ink);
    inkBehind(ctx, tree, lw, ink);
  }
  ctx.fillStyle = darker(fill, 1);
  ctx.fill(trunk);
  ctx.fillStyle = fill;
  ctx.fill(tree);
  const dark = shade === true ? darker(fill, 0.55) : shade;
  if (dark) {
    ctx.save();
    ctx.clip(tree);
    ctx.fillStyle = dark;
    ctx.fillRect(x + h * 0.03, base - h - 2, h * 0.4, h + 4);
    ctx.restore();
  }
}

// A perched black bird (crow) or, when flying, a flapping silhouette: a
// bold little ink shape with a paper eye.
export function crow(ctx, x, y, t, fly, gx = 0, gy = 0) {
  ctx.save();
  ctx.fillStyle = C.ink;
  if (fly) {
    ctx.translate(x + gx, y - 24 + gy);
    const f = Math.sin(fly * 16) * 10;
    ctx.beginPath();
    ctx.moveTo(-27, -f);
    ctx.quadraticCurveTo(-13, -11 - f * 0.4, -2, -3);
    ctx.quadraticCurveTo(0, -5, 2, -3);
    ctx.quadraticCurveTo(13, -11 - f * 0.4, 27, -f);
    ctx.quadraticCurveTo(13, 3, 5, 7);
    ctx.quadraticCurveTo(0, 10, -5, 7);
    ctx.quadraticCurveTo(-13, 3, -27, -f);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(6, -3, 5, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(9, -6);
    ctx.lineTo(18, -2);
    ctx.lineTo(9, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }
  const bob = Math.sin(t * 2 + x) * 1.2;
  ctx.translate(x, y + bob);
  line(ctx, C.ink, 2.4);
  ctx.beginPath();
  ctx.moveTo(-3, -9);
  ctx.lineTo(-4, 0);
  ctx.moveTo(4, -9);
  ctx.lineTo(5, 0);
  ctx.stroke();
  // Fat body with a tail, and a round head.
  ctx.beginPath();
  ctx.moveTo(-28, -8);
  ctx.quadraticCurveTo(-20, -18, -14, -22);
  ctx.bezierCurveTo(-6, -33, 12, -32, 14, -19);
  ctx.bezierCurveTo(15, -10, 4, -6, -8, -7);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(11, -29, 8.5, 0, TAU);
  ctx.fill();
  // Beak.
  ctx.beginPath();
  ctx.moveTo(17, -33);
  ctx.lineTo(30, -27);
  ctx.lineTo(17, -24);
  ctx.closePath();
  ctx.fillStyle = C.slate;
  ctx.fill();
  // Eye.
  ctx.fillStyle = C.paper;
  ctx.beginPath();
  ctx.arc(13, -31, 2.6, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// A colour made translucent. Accepts a palette colour or the old
// "rgba(r,g,b," prefix form.
const tint = (c, a) => (c.endsWith(",") ? `${c}${a})` : alpha(c, a));

let mistGrad = null;
let mistKey = "";
let mistCtx = null;
const mistHash = (n, b) => Math.abs(Math.sin(n * 12.9898 + b * 78.233) * 43758.5453) % 1;

// Drifting mist over a chasm or a cellar floor, drawn per frame in front of
// the playfield. Two parts, both clean:
//   - the frame darkens toward the bottom (a gradient: allowed for mist), so
//     a pit reads as deep and the bottom edge stays a dark foreground tone;
//   - three flat fog banks with low, lobed, crisp tops drift past at
//     different speeds, each a little denser than the one behind it.
// It starts at `top`, below where anything is played.
//   top     y where the fog banks begin (default 610)
//   color   fog colour (default silver). A palette colour or a mix();
//           the old "rgba(r,g,b," prefix form is still accepted
//   dark    colour the depth fades to (default ink)
//   depth   how dark the very bottom gets, 0..1 (default 0.85; 0 = none)
//   amount  fog strength multiplier (default 1; 0 = no fog banks)
export function drawMist(ctx, camX, g, { top = 610, color = C.silver, dark = C.ink, depth = 0.85, amount = 1 } = {}) {
  if (depth > 0) {
    const key = `${top}|${dark}|${depth}`;
    if (mistCtx !== ctx || mistKey !== key) {
      mistGrad = ctx.createLinearGradient(0, top - 30, 0, H);
      mistGrad.addColorStop(0, tint(dark, 0));
      mistGrad.addColorStop(1, tint(dark, depth));
      mistCtx = ctx;
      mistKey = key;
    }
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, top - 30, W, H - top + 30);
  }
  if (amount <= 0) return;
  for (let b = 0; b < 3; b++) {
    const sp = 150 + b * 50; // lobe spacing
    const base = top + 34 + b * 24; // the line the lobes sit on
    const tall = 18 + b * 7; // lobe height
    const off = camX * (0.75 + b * 0.2) + g.time * (9 + b * 7) + b * 137;
    const first = Math.floor(off / sp) - 1;
    ctx.fillStyle = tint(color, Math.min(1, (0.1 + b * 0.05) * amount));
    ctx.beginPath();
    ctx.moveTo(-sp, H);
    ctx.lineTo(-sp, base);
    for (let cell = first; cell * sp - off < W + sp; cell++) {
      const h1 = mistHash(cell, b);
      const h2 = mistHash(cell + 31.7, b);
      const cx = cell * sp - off + (h1 - 0.5) * sp * 0.2;
      ctx.ellipse(cx, base, sp * (0.62 + h2 * 0.26), tall * (0.55 + h1 * 0.45), 0, Math.PI, TAU);
    }
    ctx.lineTo(W + sp, base);
    ctx.lineTo(W + sp, H);
    ctx.closePath();
    ctx.fill();
  }
}

export { C, TAU, rng, makeLayer, wash, paperTexture, roughStroke };
