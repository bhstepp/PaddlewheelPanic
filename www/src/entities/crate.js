// Crates: solid boxes; stack them to make steps.
import { PALETTE as C } from "../art/palette.js";
import { LINE, rng, cached, shape, cel, ink } from "../art/ink.js";

export class Crate {
  constructor(o) {
    this.type = "crate";
    this.x = o.x;
    this.y = o.y - (o.h ?? 80); // level data gives the bottom (what it rests on)
    this.w = o.w ?? 80;
    this.h = o.h ?? 80;
    this.solid = "full";
    this.safe = true;
    this.breakable = !!o.breakable; // a drum BOOM or a washboard dash smashes it
    this.legs = !!o.legs; // a raised block: drawn on legs, its crawl space open
    this.footY = o.footY ?? null; // the top of the surface the legs stand on
    this.broken = false;
    this.seed = o.x * 7 + this.y;
    this.dx = 0;
    this.dy = 0;
  }

  update() {}

  reset() {
    if (this.breakable) {
      this.broken = false;
      this.solid = "full";
    }
  }

  draw(ctx, g) {
    if (this.broken) return;
    // A raised block (legs: true) stands on legs down to the surface under
    // it (footY), with an open crawl space to slide through. The legs go in
    // first, behind the block: every zone's block skin gets them. A zone
    // can draw its own with skins.blockLegs(ctx, crate, g).
    if (this.legs) {
      const foot = this.footY ?? this.y + this.h + LEGS.clear;
      const lg = g?.theme?.skins?.blockLegs;
      if (lg) lg(ctx, this, g);
      else if (foot > this.y + this.h + 2) drawLegs(ctx, this.x, this.y + this.h, this.w, foot - this.y - this.h);
    }
    const sk = g?.theme?.skins?.block;
    if (sk) return sk(ctx, this, g);
    // The key carries everything the sprite depends on: sprites outlive the
    // level, and a breakable crate must never be drawn as a solid one.
    const key = `crate:${this.x}:${this.y}:${this.w}:${this.h}:${this.breakable}`;
    const spr = cached(key, this.w + 8, this.h + 8, (c) => paintCrate(c, this.w, this.h, this.x * 7 + this.y, this.breakable));
    ctx.drawImage(spr.canvas, this.x - 4, this.y - 4, spr.w, spr.h);
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- legs

// The crawl space under a raised block says "slide under here" at a glance:
// it is backed in shadow (a slate hollow with the block's charcoal shadow
// across its top), framed by two sturdy silver legs at the block's ends
// with flared feet, and the floor's paper tread runs on underneath.
// Nothing crosses the opening: no rail, no brace. The legs are drawn behind
// the hero, who slides in front of them as under a table. A zone can draw
// its own (skins.blockLegs; the Mountains' trestle does).
const LEGS = {
  clear: 56, // the crawl space's height when the level does not give footY
  w: 15, // a leg's width
  inset: 7, // from the block's ends to the legs' outer edges
  foot: 5, // how far a foot flares past its leg at each side
  hollow: C.slate, // the shadow behind the opening (as under the Mountains' boulders)
  deep: C.charcoal, // and the block's own shadow across its top
  band: 12,
};

function drawLegs(ctx, x, top, w, depth) {
  const key = `crate:legs:${w}:${Math.round(depth)}`;
  const spr = cached(key, w + 24, Math.round(depth) + 12, (c) => paintLegs(c, w, Math.round(depth)));
  ctx.drawImage(spr.canvas, x - 12, top - 6, spr.w, spr.h);
}

// Local coordinates: the block's bottom left corner is (12, 6); the floor
// is `depth` below it.
function paintLegs(ctx, w, depth) {
  ctx.translate(12, 6);
  const { inset, foot } = LEGS;
  const lw = Math.min(LEGS.w, w * 0.16);
  // The hollow: the shadow under the block, from leg to leg, behind them.
  ctx.fillStyle = LEGS.hollow;
  ctx.fillRect(inset + 2, -2, w - inset * 2 - 4, depth + 2);
  ctx.fillStyle = LEGS.deep;
  ctx.fillRect(inset + 2, -2, w - inset * 2 - 4, LEGS.band + 2);
  // The legs: a post a little wider at the foot, on a flared foot.
  for (const side of [0, 1]) {
    const x0 = side ? w - inset - lw : inset;
    const post = shape.poly([[x0 + 1, -4], [x0 + lw - 1, -4], [x0 + lw + 1.5, depth - 6], [x0 - 1.5, depth - 6]]);
    const pad = shape.round(x0 - foot, depth - 8, lw + foot * 2, 8, 3.5);
    ink(ctx, post, LINE.prop * 2);
    ink(ctx, pad, LINE.prop * 2);
    cel(ctx, post, { fill: C.silver, shade: C.ash, depth: lw * 0.4 });
    cel(ctx, pad, { fill: C.silver, shade: C.ash, depth: 4 });
  }
}

// A chunky crate. It speaks the dock's language from the top down: a PAPER
// top board from edge to edge (the surface you land on) with a line under
// it, then silver frame boards, the two on the shadow side one tone darker,
// round a paper panel with ONE thing on it: an X brace. A nail in each
// corner. No lettering: nothing on a crate has to be read.
// A breakable crate (a drum BOOM or a dash smashes it) is a rickety one: a
// dark, empty inside behind a few loose slats, cracked from top to bottom.
function paintCrate(ctx, w, h, seed, breakable) {
  const r = rng(seed);
  ctx.translate(4, 4);
  const f = Math.round(clamp(Math.min(w, h) * 0.135, 8, 12)); // frame board width
  const box = shape.round(0, 0, w, h, 5);
  const iw = w - 2 * f;
  const ih = h - 2 * f;
  const panel = shape.rect(f, f, iw, ih);

  // Frame: silver, the bottom and right boards in shadow, the top board
  // paper to its full height.
  ctx.fillStyle = C.silver;
  ctx.fill(box);
  ctx.save();
  ctx.clip(box);
  ctx.fillStyle = C.ash;
  ctx.fillRect(0, h - f, w, f);
  ctx.fillRect(w - f, f, f, h - f);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, w, f);
  ctx.restore();

  ctx.save();
  ctx.clip(panel);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  if (breakable) {
    paintSlats(ctx, r, f, iw, ih);
  } else {
    ctx.fillStyle = C.paper;
    ctx.fillRect(f, f, iw, ih);
    // The X brace: two boards, one over the other.
    for (const [x0, y0, x1, y1] of [[f, h - f, w - f, f], [f, f, w - f, h - f]]) {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const nx = (-(y1 - y0) / len) * 5;
      const ny = ((x1 - x0) / len) * 5;
      ctx.beginPath();
      ctx.moveTo(x0 + nx, y0 + ny);
      ctx.lineTo(x1 + nx, y1 + ny);
      ctx.lineTo(x1 - nx, y1 - ny);
      ctx.lineTo(x0 - nx, y0 - ny);
      ctx.closePath();
      ctx.fillStyle = C.silver;
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();

  ink(ctx, panel, LINE.detail);
  // The top board's lower edge, out to both sides.
  ink(ctx, shape.poly([[1, f], [w - 1, f]], false), LINE.detail);
  ink(ctx, box);
  // A nail in each corner.
  ctx.fillStyle = C.ink;
  for (const [nx, ny] of [[f / 2 + 1, f / 2 + 1], [w - f / 2 - 1, f / 2 + 1], [f / 2 + 1, h - f / 2 - 1], [w - f / 2 - 1, h - f / 2 - 1]]) {
    ctx.beginPath();
    ctx.arc(nx, ny, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The face of a breakable crate: loose paper slats with the dark inside
// showing between them, and one big crack from top to bottom. The context
// is clipped to the panel.
function paintSlats(ctx, r, f, iw, ih) {
  ctx.fillStyle = C.ink;
  ctx.fillRect(f, f, iw, ih);
  const n = ih >= 60 ? 3 : 2;
  const gap = 6;
  const sh = (ih - gap * (n - 1)) / n;
  ctx.fillStyle = C.paper;
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.translate(f + iw / 2, f + i * (sh + gap) + sh / 2);
    ctx.rotate((i % 2 ? 1 : -1) * r.range(0.02, 0.035));
    ctx.fillRect(-iw / 2 - 4, -sh / 2, iw + 8, sh);
    ctx.restore();
  }
  // The crack: an uneven zigzag, widest in the middle, with one spur.
  const cx = f + iw * r.range(0.42, 0.58);
  const steps = n * 2 - 1;
  const lean = r.range(-0.06, 0.06) * iw;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const end = i === 0 || i === steps;
    const u = end ? i / steps : (i + r.range(-0.22, 0.22)) / steps;
    const swing = end ? 0.02 : r.range(0.07, 0.13);
    pts.push([cx + lean * (u - 0.5) + (i % 2 ? 1 : -1) * iw * swing, f + ih * u, 1 + 2.8 * Math.sin(Math.PI * u)]);
  }
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  pts.forEach(([x, y, hw], i) => (i ? ctx.lineTo(x - hw, y) : ctx.moveTo(x - hw, y)));
  for (let i = steps; i >= 0; i--) ctx.lineTo(pts[i][0] + pts[i][2], pts[i][1]);
  ctx.closePath();
  ctx.fill();
  const [sx, sy] = pts[2];
  const dir = sx > cx ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + dir * iw * 0.13, sy - ih * 0.05);
  ctx.lineTo(sx + dir * iw * 0.2, sy + ih * 0.03);
  ctx.stroke();
}
