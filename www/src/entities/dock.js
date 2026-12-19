// Docks: long, solid, safe. The landing dock carries the flag post.
//
// The River's platform look, which the other zones' ledge skins follow: a
// thick slab with a PAPER top (the lit surface you stand on) over a silver
// face, one 4 px ink outline around it, a flat dark shadow right under it,
// and a few fat, simple supports. Paper on top always means "land here".
import { PALETTE as C, SERIF } from "../art/palette.js";
import { CONFIG } from "../config.js";
import { LINE, rng, cached, shape, cel, shapeCel, ink, piling } from "../art/ink.js";

const TAU = Math.PI * 2;

export class Dock {
  constructor(o) {
    this.type = "dock";
    this.x = o.x;
    this.y = o.y;
    this.w = o.w;
    this.h = CONFIG.height - o.y;
    this.solid = "full";
    this.safe = true;
    this.landing = !!o.landing;
    this.dx = 0;
    this.dy = 0;
  }

  update() {}

  draw(ctx, g) {
    const sk = g.theme?.skins?.ledge;
    if (sk) {
      sk(ctx, this, g);
      if (this.landing) this.drawFlag(ctx, g);
      return;
    }
    const { x, y, w } = this;
    const water = CONFIG.waterY;
    const sh = water + 60 - y + 6;
    const spr = cached(`dock:${x}:${y}:${w}`, w + 12, sh, (c) => paintDock(c, w, water - y, x));
    ctx.drawImage(spr.canvas, x - 6, y - 6, spr.w, spr.h);
    // Mooring bollards at each end bounce on the beat. They stand on the
    // deck line: their foot shares the deck's top outline.
    const bol = cached("dock:bollard", 40, 48, paintBollard);
    for (const px of [x + 16, x + w - 16]) {
      const s = 1 + g.beat * 0.1;
      ctx.save();
      ctx.translate(px, y);
      ctx.scale(1 / Math.sqrt(s), s);
      ctx.drawImage(bol.canvas, -20, -44, 40, 48);
      ctx.restore();
    }
    if (this.landing) this.drawFlag(ctx, g);
  }

  // The finish: a name board, a striped pole and a waving pennant. Shared by
  // every zone (the board shows the theme's landingSign).
  drawFlag(ctx, g) {
    const fx = g.level.landing.x;
    const top = this.y - 230;
    const t = g.time;

    const text = g.theme?.landingSign ?? "THE LANDING";
    const sign = cached(`dock:sign:${text}`, SIGN_W, SIGN_H, (c) => paintSign(c, text));
    ctx.save();
    ctx.translate(fx - 150, this.y - 98);
    ctx.rotate(-0.03);
    ctx.drawImage(sign.canvas, -SIGN_W / 2, -SIGN_TOP, SIGN_W, SIGN_H);
    ctx.restore();

    const pole = cached("dock:pole", 44, POLE_H, paintPole);
    ctx.drawImage(pole.canvas, fx - 22, top - 20, 44, POLE_H);

    // The pennant: a paper streamer with one shadow fold along its lower
    // edge and a star. It ripples from the hoist outward.
    const hx = fx + 7;
    const wave = (u) => Math.sin(t * 6 - u * 5) * 8 * u;
    const upper = (u) => top + 8 + u * 30 + wave(u);
    const lower = (u) => top + 68 - u * 30 + wave(u);
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(hx, upper(0));
      for (let i = 1; i <= 10; i++) ctx.lineTo(hx + i * 11, upper(i / 10));
      for (let i = 9; i >= 0; i--) ctx.lineTo(hx + i * 11, lower(i / 10));
      ctx.closePath();
    };
    ctx.save();
    ctx.lineJoin = "round";
    trace();
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = C.silver;
    ctx.beginPath();
    ctx.moveTo(hx, lower(0) - 9);
    for (let i = 1; i <= 10; i++) ctx.lineTo(hx + i * 11, lower(i / 10) - 9 * (1 - i / 10) - 2);
    ctx.lineTo(hx + 110, lower(1) + 20);
    ctx.lineTo(hx, lower(0) + 20);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    starPath(ctx, hx + 33, top + 38 + wave(0.3), 12.5);
    ctx.fillStyle = C.ink;
    ctx.fill();
    trace();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.prop;
    ctx.stroke();
    ctx.restore();
  }
}

function starPath(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.5 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

const dot = (ctx, x, y, r) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
};

// ---------------------------------------------------------------- the dock

const SLAB = 24; // deck slab thickness
const TREAD = 9; // the paper strip on top: the surface you walk on
const SHADOW = 13; // the flat dark band right under the slab
const BRACE = C.charcoal; // the slanting timbers under it: part of that shadow

// Paint a dock once. Local coordinates: deck top at y = 6, x offset 6.
function paintDock(ctx, w, waterDepth, seed) {
  const r = rng(seed + 17);
  const ox = 6;
  const top = 6;
  const water = top + waterDepth;
  const bottom = water + 54;
  const under = top + SLAB;

  const inset = Math.min(22, w * 0.25);
  const n = Math.max(2, Math.round(w / 150) + 1);
  const posts = [];
  for (let i = 0; i < n; i++) posts.push(ox + inset + ((w - inset * 2) * i) / (n - 1));

  // One slanting brace per bay, leaning alternate ways: flat dark timbers
  // with no line of their own. They belong to the deck's shadow, which they
  // run out of at the top, and end behind a piling at the bottom.
  const hi = under + SHADOW - 4;
  const lo = water - 12;
  if (lo - hi > 16) {
    ctx.strokeStyle = BRACE;
    ctx.lineWidth = 9;
    ctx.lineCap = "butt";
    ctx.beginPath();
    for (let i = 0; i < n - 1; i++) {
      const [y0, y1] = i % 2 ? [lo, hi] : [hi, lo];
      ctx.moveTo(posts[i], y0);
      ctx.lineTo(posts[i + 1], y1);
    }
    ctx.stroke();
  }

  // Fat pilings with one shadow band, and a paper foam ring where each
  // meets the water.
  for (const px of posts) {
    piling(ctx, px, under - 2, bottom, 24, r, { cap: false });
    ctx.strokeStyle = C.paper;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(px, water + 1, 19, 5, 0, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }

  // The deck's shadow: one flat dark band across everything under the slab,
  // from the outer edge of the first piling's outline to that of the last.
  const edge = 12 + LINE.prop / 2;
  const sx0 = Math.max(ox + 5, posts[0] - edge);
  const sx1 = Math.min(ox + w - 5, posts[n - 1] + edge);
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(sx0, under - 2, sx1 - sx0, SHADOW + 2);

  // The deck slab.
  const slab = shape.round(ox, top, w, SLAB, 6);
  cel(ctx, slab, { fill: C.silver, shade: C.ash, depth: 5 });
  ctx.save();
  ctx.clip(slab);
  ctx.fillStyle = C.paper;
  ctx.fillRect(ox, top, w, TREAD);
  ctx.restore();
  // The tread's front edge, and a few board seams on the face.
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(ox + 1, top + TREAD);
  ctx.lineTo(ox + w - 1, top + TREAD);
  for (let sx = ox + r.range(70, 130); sx < ox + w - 50; sx += r.range(120, 190)) {
    ctx.moveTo(sx, top + TREAD);
    ctx.lineTo(sx, top + SLAB);
  }
  ctx.stroke();
  ink(ctx, slab);
}

// A stubby mooring post with a mushroom cap and one fat turn of rope dropped
// round its foot. Painted in a 40 x 48 box, standing on y = 44: the rope's
// lower outline lies on the deck's own.
// Each part's shadow band is deep enough to show a clear 3 px past the
// outline that covers its edge: a thinner one reads as a hairline.
function paintBollard(ctx) {
  shapeCel(ctx, shape.rect(11, 23, 18, 21), { fill: C.silver, shade: C.ash, depth: 9 });
  const turn = shape.round(6.5, 32.5, 27, 11.5, 5.75);
  cel(ctx, turn, { fill: C.paper, shade: C.silver, depth: 5.5, line: LINE.small });
  ctx.save();
  ctx.clip(turn);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.thin;
  ctx.beginPath();
  for (const tx of [15, 25]) {
    ctx.moveTo(tx - 3, 45);
    ctx.lineTo(tx + 3, 31.5);
  }
  ctx.stroke();
  ctx.restore();
  ink(ctx, turn, LINE.small);
  shapeCel(ctx, shape.round(6, 15, 28, 10, 5), { fill: C.paper, shade: C.silver, depth: 6.5 });
}

// ---------------------------------------------------------------- the landing

// The sign sprite: the board near the top, the post below it. drawFlag puts
// sprite row SIGN_TOP at 98 px above the deck, so the post (which ends at
// row SIGN_TOP + 102) stands on the tread.
const SIGN_W = 264;
const SIGN_H = 144;
const SIGN_TOP = 34;
const BOARD = { y: 6, h: 64, min: 184, max: 236 }; // the board is as wide as the name needs
const POLE_H = 262;

// The name board on its post. A sign that starts with "THE" gets the classic
// two-line layout: a small THE between two rules over the name in big type.
// The board grows with the name; past its widest, the type shrinks to fit.
function paintSign(ctx, text) {
  const cx = SIGN_W / 2;
  const words = text.split(" ");
  const twoLine = words.length > 1 && words[0] === "THE";
  const name = twoLine ? words.slice(1).join(" ") : text;
  let size = twoLine ? 27 : 24;
  ctx.font = `bold ${size}px ${SERIF}`;
  const tw = ctx.measureText(name).width;
  const bw = Math.min(BOARD.max, Math.max(BOARD.min, Math.ceil(tw) + 56));
  if (tw > bw - 52) size = Math.floor((size * (bw - 52)) / tw);
  const bx = cx - bw / 2;

  // Post.
  const postTop = BOARD.y + BOARD.h - 8;
  shapeCel(ctx, shape.rect(cx - 7, postTop, 14, SIGN_TOP + 102 - postTop), { fill: C.silver, shade: C.ash, depth: 5 });
  // Board, with a nail at each end.
  shapeCel(ctx, shape.round(bx, BOARD.y, bw, BOARD.h, 12), { fill: C.paper, shade: C.silver, depth: 7 });
  ctx.fillStyle = C.ink;
  dot(ctx, bx + 13, BOARD.y + BOARD.h / 2, 2.6);
  dot(ctx, bx + bw - 13, BOARD.y + BOARD.h / 2, 2.6);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (twoLine) {
    ctx.font = `bold 12px ${SERIF}`;
    const tw3 = ctx.measureText("T H E").width;
    ctx.fillText("T H E", cx, BOARD.y + 17);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.thin;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const k of [-1, 1]) {
      ctx.moveTo(cx + k * (tw3 / 2 + 8), BOARD.y + 16.5);
      ctx.lineTo(cx + k * (tw3 / 2 + 30), BOARD.y + 16.5);
    }
    ctx.stroke();
  }
  ctx.font = `bold ${size}px ${SERIF}`;
  ctx.fillText(name, cx, twoLine ? BOARD.y + 41 : BOARD.y + BOARD.h / 2 + 1);
}

// The finish pole: paper with bold slanting stripes, a ball on top and a
// collar where it meets the deck. Painted in a 44-wide box, pole top at
// y = 20, deck at y = 252.
function paintPole(ctx) {
  const cx = 22;
  const top = 20;
  const deck = 252;
  const pole = shape.round(cx - 8, top, 16, deck - top, 4);
  ctx.fillStyle = C.paper;
  ctx.fill(pole);
  ctx.save();
  ctx.clip(pole);
  ctx.fillStyle = C.ink;
  for (let y = top + 34; y < deck; y += 40) {
    ctx.beginPath();
    ctx.moveTo(cx - 10, y + 8);
    ctx.lineTo(cx + 10, y - 8);
    ctx.lineTo(cx + 10, y + 8);
    ctx.lineTo(cx - 10, y + 24);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ink(ctx, pole);
  shapeCel(ctx, shape.round(cx - 14, deck - 8, 28, 12, 4), { fill: C.silver, shade: C.ash, depth: 4 });
  shapeCel(ctx, shape.oval(cx, top - 3, 11), { fill: C.paper, shade: C.silver, depth: 5 });
}
