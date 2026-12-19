// The "Ink & Cel" drawing kit: every theme, prop and screen draws through
// these helpers, so the whole game shares one finish.
//
// The look (see the art brief): bold ink cartoon on soft, simple backdrops.
//   Value   Sky and far layers are pale and flat; the playfield is paper and
//           silver with solid ink; the foreground is dark silhouette.
//   Line    One line language: uniform width, round caps and joins, no wobble.
//           Use LINE for widths. Playfield outlines are ink, 4 px.
//   Shade   Cel shading only: a flat fill, ONE crisp shadow shape on the
//           lower right (light comes from the upper left, always), maybe one
//           small paper highlight. cel() / shapeCel() do exactly that.
//   Detail  No texture of any kind. Two or three deliberate details per object.
//   Colour  Only the six palette colours and blends of them: mix(), tone(),
//           darker(), lighter(), alpha(). Never type a new hex colour.
//
// Recipes:
//   A playfield prop: flat fill, one crescent, a 4 px ink outline, then two
//   or three interior details.
//     const body = shape.round(x, y, 72, 72, 8);
//     shapeCel(ctx, body, { fill: C.silver, shade: true, light: C.paper });
//     ink(ctx, brace, LINE.detail);
//   A thing made of overlapping parts: one outline around all of it.
//     for (const p of parts) inkBehind(ctx, p);
//     for (const p of parts) cel(ctx, p, { fill: C.paper, shade: true });
//   A background shape: pale, flat, no outline (or a thin slate one).
//     cel(ctx, hill, { fill: tone(4.4), shade: tone(4.1) });
//
// Static art is painted once into offscreen canvases (makeLayer, cached) and
// reused every frame. The drawing helpers are cheap enough to call per frame
// too: none of them allocates a canvas (only makeLayer and cached do, once).
import { PALETTE as C } from "./palette.js";

export const TAU = Math.PI * 2;

// ---------------------------------------------------------------- rules as numbers

// Line widths in logical pixels.
//   prop    outline of anything on the playfield (hero, platforms, props, enemies)
//   big     outline of very large playfield things (the Captain's vehicle)
//   small   outline of playfield things under ~30 px (pickups, small critters)
//   detail  interior detail lines on playfield objects (seams, hoops, braces)
//   thin    the thinnest line allowed on the playfield
//   back    background lines, when a backdrop needs one at all. Never in ink:
//           use slate or lighter.
export const LINE = Object.freeze({ thin: 2, detail: 2.4, small: 3, prop: 4, big: 5, back: 1.8 });

// Unit vector pointing from any object toward the light: the upper left of
// the SCREEN. Shadows fall the other way. Use it to place your own
// highlights consistently; inside a rotated or mirrored context ask
// shadowDir(ctx) instead.
export const LIGHT = Object.freeze({ x: -0.6, y: -0.8 });

// Small deterministic RNG so every painting looks the same each load.
// (Level generation uses it too: never change the sequence.)
export function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + r() * (hi - lo);
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  return r;
}

// Offscreen canvas painted at `res` pixels per logical unit.
export function makeLayer(w, h, res) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * res);
  c.height = Math.ceil(h * res);
  const ctx = c.getContext("2d");
  ctx.scale(res, res);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  return { canvas: c, ctx, w, h };
}

export function layerRes() {
  return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- colour

// The palette from darkest to lightest: tone positions 0..5.
const LADDER = [C.ink, C.charcoal, C.slate, C.ash, C.silver, C.paper];

const rgbMemo = new Map();
// [r, g, b] of a palette name ("silver"), "#rgb", "#rrggbb", "rgb()" or
// "rgba()" string; null when it cannot be read.
function rgbOf(color) {
  let v = rgbMemo.get(color);
  if (v !== undefined) return v;
  v = null;
  const s = C[color] ?? color;
  if (typeof s === "string") {
    if (s[0] === "#") {
      const hex = s.length === 4 ? s[1] + s[1] + s[2] + s[2] + s[3] + s[3] : s.slice(1, 7);
      const n = parseInt(hex, 16);
      if (hex.length === 6 && !Number.isNaN(n)) v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    } else {
      const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s);
      if (m) v = [+m[1], +m[2], +m[3]];
    }
  }
  if (rgbMemo.size > 2000) rgbMemo.clear();
  rgbMemo.set(color, v);
  return v;
}

const hex2 = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0");

const mixMemo = new Map();
// Blend two palette colours: mix(C.silver, C.ash, 0.5) is the tone halfway
// between them, as a "#rrggbb" string. This is the ONLY way to get an
// in-between tone (never type a new hex colour). a and b may be palette
// colours, palette names ("silver") or earlier mix() results. t runs 0..1
// (0 = a, 1 = b) in steps of 1/128; results are memoised, so calling it per
// frame is free.
export function mix(a, b, t = 0.5) {
  const q = Math.round(clamp(t, 0, 1) * 128);
  if (q === 0) return C[a] ?? a;
  if (q === 128) return C[b] ?? b;
  const key = `${a}|${b}|${q}`;
  let v = mixMemo.get(key);
  if (v) return v;
  const p = rgbOf(a);
  const s = rgbOf(b);
  if (!p || !s) return C[a] ?? a;
  const u = q / 128;
  v = `#${hex2(p[0] + (s[0] - p[0]) * u)}${hex2(p[1] + (s[1] - p[1]) * u)}${hex2(p[2] + (s[2] - p[2]) * u)}`;
  if (mixMemo.size > 4000) mixMemo.clear();
  mixMemo.set(key, v);
  return v;
}

// A palette colour (or mix) made translucent: alpha(C.ink, 0.3). Use this
// instead of typing "rgba(23,22,20,0.3)" by hand.
export function alpha(color, a) {
  const p = rgbOf(color);
  if (!p) return color;
  return `rgba(${p[0]},${p[1]},${p[2]},${Math.round(clamp(a, 0, 1) * 1000) / 1000})`;
}

// Where a colour sits on the palette ladder: 0 ink, 1 charcoal, 2 slate,
// 3 ash, 4 silver, 5 paper (fractions for in-between tones).
function tonePos(color) {
  const i = LADDER.indexOf(C[color] ?? color);
  if (i >= 0) return i;
  const p = rgbOf(color);
  if (!p) return null;
  const v = (p[0] + p[1] + p[2]) / 3;
  for (let k = 0; k < 5; k++) {
    const lo = rgbOf(LADDER[k]);
    const hi = rgbOf(LADDER[k + 1]);
    const l = (lo[0] + lo[1] + lo[2]) / 3;
    const h = (hi[0] + hi[1] + hi[2]) / 3;
    if (v <= h || k === 4) return clamp(k + (v - l) / (h - l), 0, 5);
  }
  return 5;
}

// The grey at a position on the palette ladder: tone(0) ink, tone(1)
// charcoal, tone(2) slate, tone(3) ash, tone(4) silver, tone(5) paper, and
// tone(4.5) the blend halfway between silver and paper. Handy for value
// zones: far layers live around tone(4.2)..tone(4.8), the play band's
// backdrop between tone(3) and tone(4).
export function tone(pos) {
  const p = clamp(pos, 0, 5);
  const i = Math.min(4, Math.floor(p));
  return mix(LADDER[i], LADDER[i + 1], p - i);
}

// One palette step darker (paper -> silver -> ash -> slate -> charcoal ->
// ink): the cel-shadow tone of a fill. Works on mixes too; steps may be a
// fraction.
export function darker(color, steps = 1) {
  const p = tonePos(color);
  return p === null ? color : tone(p - steps);
}

// One palette step lighter: the highlight tone of a fill.
export function lighter(color, steps = 1) {
  const p = tonePos(color);
  return p === null ? color : tone(p + steps);
}

// ---------------------------------------------------------------- paths

function traceSmooth(t, pts, closed) {
  if (pts.length < 3) {
    t.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) t.lineTo(p[0], p[1]);
    if (closed) t.closePath();
    return;
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = closed ? mid(pts[pts.length - 1], pts[0]) : pts[0];
  t.moveTo(start[0], start[1]);
  const n = closed ? pts.length : pts.length - 1;
  for (let i = closed ? 0 : 1; i < n; i++) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % pts.length]);
    t.quadraticCurveTo(p[0], p[1], m[0], m[1]);
  }
  if (closed) t.closePath();
  else t.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
}

// Smooth path through points (quadratic through midpoints), on the context's
// current path.
export function smoothPath(ctx, pts, closed = false) {
  ctx.beginPath();
  traceSmooth(ctx, pts, closed);
}

// Record a path's box, its thickness (the size cel() scales shadows by) and
// what it was built from (`geo`: by that, cel() knows a shape again when it
// is built afresh every frame, see streakOf).
function tag(p, x, y, w, h, size = Math.min(w, h), geo = null) {
  p.bounds = [x, y, w, h];
  p.size = size;
  p.geo = geo;
  return p;
}

const GEO_RECT = Object.freeze(["r"]);

function boundsOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1 - x0, y1 - y0];
}

// Path2D builders for cel() / shapeCel() / ink(). Each returned path carries
// its bounding box as `path.bounds = [x, y, w, h]` (and its thickness as
// `path.size`), which cel() reads to size its shadow, so you do not have to
// pass `bounds` yourself.
//   shape.rect(x, y, w, h)
//   shape.round(x, y, w, h, r = 8)       rounded rectangle
//   shape.oval(cx, cy, rx, ry = rx, rot = 0)
//   shape.poly(pts, closed = true)       straight-edged polygon, pts = [[x, y], ...]
//   shape.smooth(pts, closed = true)     rounded shape through the points (rubber-hose corners)
//   shape.lobes(list)                    union of ovals, list = [[x, y, rx, ry = rx], ...]:
//                                        clouds, smoke, bushes, rocks
export const shape = Object.freeze({
  rect(x, y, w, h) {
    const p = new Path2D();
    p.rect(x, y, w, h);
    return tag(p, x, y, w, h, undefined, GEO_RECT);
  },
  round(x, y, w, h, r = 8) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    const p = new Path2D();
    p.moveTo(x + rr, y);
    p.arcTo(x + w, y, x + w, y + h, rr);
    p.arcTo(x + w, y + h, x, y + h, rr);
    p.arcTo(x, y + h, x, y, rr);
    p.arcTo(x, y, x + w, y, rr);
    p.closePath();
    return tag(p, x, y, w, h, undefined, ["o", rr]);
  },
  oval(cx, cy, rx, ry = rx, rot = 0) {
    const p = new Path2D();
    p.ellipse(cx, cy, rx, ry, rot, 0, TAU);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const hw = Math.hypot(rx * c, ry * s);
    const hh = Math.hypot(rx * s, ry * c);
    return tag(p, cx - hw, cy - hh, hw * 2, hh * 2, Math.min(rx, ry) * 2, ["e", rx, ry, rot]);
  },
  poly(pts, closed = true) {
    const p = new Path2D();
    pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    if (closed) p.closePath();
    return tag(p, ...boundsOf(pts), undefined, ["p", pts, closed]);
  },
  smooth(pts, closed = true) {
    const p = new Path2D();
    traceSmooth(p, pts, closed);
    return tag(p, ...boundsOf(pts), undefined, ["s", pts, closed]);
  },
  lobes(list) {
    const p = new Path2D();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y, rx, ry = rx] of list) {
      p.moveTo(x + rx, y);
      p.ellipse(x, y, rx, ry, 0, 0, TAU);
      x0 = Math.min(x0, x - rx);
      x1 = Math.max(x1, x + rx);
      y0 = Math.min(y0, y - ry);
      y1 = Math.max(y1, y + ry);
    }
    p.union = true; // overlapping parts: outline it from behind (see shapeCel)
    return tag(p, x0, y0, x1 - x0, y1 - y0, undefined, ["l", list]);
  },
});

// A point every `step` units along a polyline (no smoothing).
function resample(pts, step) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// A point about every `step` units along a smooth curve that passes through
// every given point (Catmull-Rom). Two points give a straight line.
function spline(pts, step) {
  const n = pts.length;
  if (n < 3) return resample(pts, step);
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const k = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < k; j++) {
      const t = j / k;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[n - 1]);
  return out;
}

// ---------------------------------------------------------------- ink line

// Ink-coloured lines are never thinner than LINE.thin: the playfield has no
// hairlines. Lighter (background) colours keep the width they ask for.
const inkWidth = (w, color) => (color === C.ink ? Math.max(w, LINE.thin) : w);

// The one line of the game: a crisp, uniform, round-joined stroke of a
// Path2D. Defaults to the playfield outline (ink, LINE.prop = 4 px).
//   ink(ctx, path)                         playfield outline
//   ink(ctx, path, LINE.detail)            interior detail line
//   ink(ctx, path, LINE.back, C.slate)     background line (never ink there)
// Draw it AFTER the fills of the shape it outlines. Leaves the context's
// stroke settings untouched. A width of 0 draws nothing.
export function ink(ctx, path, w = LINE.prop, color = C.ink) {
  if (!(w > 0)) return;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = inkWidth(w, color);
  ctx.stroke(path);
  ctx.restore();
}

// Outline a silhouette made of several overlapping parts: call this for each
// part BEFORE filling any of them. It strokes at twice the width, so once the
// fills are on top only the outer `w` px of line is left and the parts read
// as one object (no lines where they overlap).
//   for (const p of parts) inkBehind(ctx, p);
//   for (const p of parts) cel(ctx, p, { fill: C.paper, shade: true });
export function inkBehind(ctx, path, w = LINE.prop, color = C.ink) {
  if (!(w > 0)) return;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = inkWidth(w, color) * 2;
  ctx.stroke(path);
  ctx.restore();
}

// Legacy name for ink(): one clean stroke (it used to draw a doubled,
// "sketchy" line). Same arguments; the default width stays 3.
export function roughStroke(ctx, path, w = 3, color = C.ink) {
  ink(ctx, path, w, color);
}

// ---------------------------------------------------------------- cel shading

// How far the helper fills below stay away from an edge they must not touch,
// so antialiasing never leaves a fringe of the wrong tone along it.
const EDGE = 1.5;

// The cel-shading primitive: lay a crisp crescent of `color` over whatever
// is already painted inside `path`, hugging the edge that (dx, dy) points
// to, as thick as (dx, dy) is long. It fills the part of the shape that the
// same shape, moved back by (dx, dy), does not cover.
//   rimShade(ctx, body, C.ash, 4, 5)                 shadow on the lower right
//   rimShade(ctx, body, C.paper, -2, -2.5)           rim light on the upper left
//   rimShade(ctx, body, alpha(C.ink, 0.25), 4, 5)    shadow that also tints the details under it
// Works over details you have already drawn. `path` must be one plain
// outline (holes are fine); for a union of overlapping lobes use cel() or
// shape.lobes() + cel(), which handle that.
export function rimShade(ctx, path, color, dx, dy) {
  const inv = new Path2D();
  inv.rect(-1e5, -1e5, 2e5, 2e5);
  inv.addPath(path);
  ctx.save();
  ctx.clip(path);
  ctx.translate(-dx, -dy);
  ctx.fillStyle = color;
  ctx.fill(inv, "evenodd");
  ctx.restore();
}

// The direction shadows fall (away from the light), as a unit vector [x, y]
// in the context's CURRENT drawing space. On screen that is always the lower
// right, whatever rotation, mirroring or squash the context carries, so a
// shape drawn inside ctx.scale(-1, 1) is still lit from the upper left.
// cel() uses it; use it for hand-placed shadows and highlights too:
//   const [sx, sy] = shadowDir(ctx);
//   rimShade(ctx, body, C.ash, sx * 5, sy * 5);
export function shadowDir(ctx) {
  const m = ctx.getTransform?.();
  if (m) {
    const det = m.a * m.d - m.b * m.c;
    if (det) {
      const x = (m.c * LIGHT.y - m.d * LIGHT.x) / det;
      const y = (m.b * LIGHT.x - m.a * LIGHT.y) / det;
      const n = Math.hypot(x, y);
      if (n > 0) return [x / n, y / n];
    }
  }
  return [-LIGHT.x, -LIGHT.y];
}

// Shadow strip of an already filled shape: `tone` (at opacity `a`) over the
// part of `path` within `d` of its edge on the (ux, uy) side. Two flat
// fills and no inverse path, so it is correct for any path, unions of lobes
// included.
function shadeSide(ctx, path, fill, shadeTone, a, ux, uy, d) {
  const ga = ctx.globalAlpha;
  if (ga < 0.999) {
    // The caller is fading the object: one overlay, so nothing is blended twice.
    ctx.globalAlpha = ga * a;
    rimShade(ctx, path, shadeTone, ux * d, uy * d);
    ctx.globalAlpha = ga;
    return;
  }
  ctx.save();
  ctx.clip(path);
  ctx.translate(ux * EDGE, uy * EDGE);
  ctx.globalAlpha = a;
  ctx.fillStyle = shadeTone;
  ctx.fill(path);
  ctx.globalAlpha = 1;
  ctx.translate(-ux * (EDGE + d), -uy * (EDGE + d));
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.restore();
}

// ---- the highlight streak
//
// The highlight is one stroke: a line of a single width with round ends,
// laid parallel to the edge that faces the light. (It used to be the sliver
// between two shifted copies of the shape, which thins to a hairline on
// every edge that only half faces the light.) To find where the line goes,
// the shape is filled once on a small scratch canvas turned so that the
// light falls straight down it: each column is then a ray of light and the
// first solid pixel in it is the lit edge. That look costs a fraction of a
// millisecond, so what it finds is kept (see streakOf).
const STREAK = {
  facing: 0.5, // the streak follows the edge while it faces the light this squarely (cosine: 0.5 is 60 degrees off)
  probe: 256, // side of the scratch canvas, px
  res: 2, // scratch px per unit, at most (big shapes get fewer)
  clear: 2, // px the streak keeps from everything it does not lie against: no sliver thinner than a line is left beside it
  wall: 2.5, // the lit edge dropping faster than this from one column to the next (px per px) is a step, not a slope
  arm: 2.5, // past a corner the streak runs on for at least this many times its width, or not at all
  kept: 400, // streaks remembered by shape
};
// Twelve directions round a point, for feeling whether there is room there.
const RING = Array.from({ length: 12 }, (_, i) => [Math.cos((i * TAU) / 12), Math.sin((i * TAU) / 12)]);

let probe = null;
function probeCtx() {
  if (!probe && typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = c.height = STREAK.probe;
    probe = c.getContext("2d", { willReadFrequently: true });
  }
  return probe;
}

// The box of a path that carries none: the part of it that shows on the
// context's canvas, in the path's own units. Two small looks at it: one at
// the whole canvas, one closer at what the first found. Returns
// [box, whole]; `whole` is false when the path runs off the canvas.
function seenBox(ctx, path) {
  const c = probeCtx();
  const m = ctx.getTransform?.();
  const cv = ctx.canvas;
  if (!c || !m || !cv || !cv.width || !cv.height) return [null, false];
  const det = m.a * m.d - m.b * m.c;
  if (!det) return [null, false];
  const N = 64;
  // The window looked at, in canvas pixels.
  let wx = 0, wy = 0, ww = cv.width, wh = cv.height;
  let whole = true;
  for (let pass = 0; pass < 2; pass++) {
    const kx = N / ww;
    const ky = N / wh;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, N, N);
    c.setTransform(m.a * kx, m.b * ky, m.c * kx, m.d * ky, (m.e - wx) * kx, (m.f - wy) * ky);
    c.fill(path);
    const a = c.getImageData(0, 0, N, N).data;
    let x0 = N, x1 = -1, y0 = N, y1 = -1;
    for (let Y = 0, i = 3; Y < N; Y++) {
      for (let X = 0; X < N; X++, i += 4) {
        if (!a[i]) continue;
        if (X < x0) x0 = X;
        if (X > x1) x1 = X;
        if (Y < y0) y0 = Y;
        if (Y > y1) y1 = Y;
      }
    }
    if (x1 < 0) return [null, false];
    if (pass === 0) whole = x0 > 0 && y0 > 0 && x1 < N - 1 && y1 < N - 1;
    // What was found, one spare pixel on every side.
    wx += (x0 - 1) / kx;
    wy += (y0 - 1) / ky;
    ww = (x1 - x0 + 3) / kx;
    wh = (y1 - y0 + 3) / ky;
  }
  // Back from canvas pixels to the path's units.
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const [X, Y] of [[wx, wy], [wx + ww, wy], [wx, wy + wh], [wx + ww, wy + wh]]) {
    const dx = X - m.e;
    const dy = Y - m.f;
    const x = (m.d * dx - m.c * dy) / det;
    const y = (m.a * dy - m.b * dx) / det;
    bx0 = Math.min(bx0, x);
    bx1 = Math.max(bx1, x);
    by0 = Math.min(by0, y);
    by1 = Math.max(by1, y);
  }
  return [[bx0, by0, bx1 - bx0, by1 - by0], whole];
}

// The centre line of the highlight of `path`, as a Path2D drawn from the
// corner of `box` (so one tracing serves the same shape anywhere), or null
// if the shape has no edge that can carry a streak.
//   box        [x, y, w, h] around the shape
//   ux, uy     the direction the light travels (see shadowDir)
//   gap, l     the streak is `l` thick and starts `gap` inside the lit edge
//   reach      only edges with this much of the shape behind them are lit
//   far        how far the centre line stays from every other edge
//   shade      depth of the shadow the shape carries (0: none); the streak
//              keeps clear of that as well
function traceStreak(path, box, ux, uy, gap, l, reach, far, shade) {
  const c = probeCtx();
  if (!c) return null;
  // The scratch frame: s runs across the light, t along it.
  const vx = uy;
  const vy = -ux;
  let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
  for (const [x, y] of [[box[0], box[1]], [box[0] + box[2], box[1]], [box[0], box[1] + box[3]], [box[0] + box[2], box[1] + box[3]]]) {
    const s = x * vx + y * vy;
    const t = x * ux + y * uy;
    s0 = Math.min(s0, s);
    s1 = Math.max(s1, s);
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
  }
  const pad = 3 + 0.05 * Math.max(box[2], box[3]); // boxes given by hand are rarely exact
  s0 -= pad;
  t0 -= pad;
  const N = STREAK.probe;
  const k = Math.min(STREAK.res, N / (s1 + pad - s0), N / (t1 + pad - t0));
  if (!(k > 0)) return null;
  const nx = Math.min(N, Math.ceil((s1 + pad - s0) * k));
  const ny = Math.min(N, Math.ceil((t1 + pad - t0) * k));
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, nx, ny);
  c.setTransform(k * vx, k * ux, k * vy, k * uy, -s0 * k, -t0 * k);
  c.fill(path);
  const a = c.getImageData(0, 0, nx, ny).data;
  const row = nx * 4;

  // Where each ray enters the shape. The antialiased pixels of the edge
  // say where inside a pixel it runs.
  const front = new Float32Array(nx).fill(NaN);
  for (let X = 0; X < nx; X++) {
    let i = X * 4 + 3;
    if (a[i] >= 16) continue; // cut off by the frame: this edge is out of sight
    let Y = 0;
    while (Y < ny && a[i] < 16) {
      Y++;
      i += row;
    }
    let part = 0;
    const edge = Y + 8;
    while (Y < ny && Y < edge && a[i] < 240) {
      part += a[i];
      Y++;
      i += row;
    }
    if (Y < ny && Y < edge) front[X] = Y - part / 255;
  }

  // The streak's centre line: every point of it is gap + l / 2 from the
  // edge, measured squarely (the far side of a disc of that radius rolled
  // along the edge), so the streak is parallel to the edge all the way.
  const R = (gap + l / 2) * k;
  const m = Math.ceil(R);
  const disc = new Float32Array(2 * m + 1);
  for (let dx = -m; dx <= m; dx++) disc[dx + m] = dx * dx <= R * R ? Math.sqrt(R * R - dx * dx) : NaN;
  const line = new Float32Array(nx).fill(NaN);
  const from = new Int16Array(nx); // the column of the edge point each point of the line is measured from
  for (let X = 0; X < nx; X++) {
    if (Number.isNaN(front[X])) continue;
    let deep = front[X] + R;
    let by = X;
    for (let dx = Math.max(-m, -X); dx <= m && X + dx < nx; dx++) {
      const f = front[X + dx] + disc[dx + m];
      if (f > deep) {
        deep = f;
        by = X + dx;
      }
    }
    line[X] = deep;
    from[X] = by;
  }

  // Room for the streak round a point of its centre line: every probe on a
  // ring round it lands in the shape, or out through the lit edge itself
  // (which the line is laid against on purpose).
  const roomy = (X, T, rad) => {
    for (const [cx, cy] of RING) {
      const x = Math.floor(X + 0.5 + cx * rad);
      const y = T + cy * rad;
      if (x < 0 || x >= nx) return false;
      if (y < front[x] + 0.5) continue;
      if (y >= ny || a[Math.floor(y) * row + x * 4 + 3] < 128) return false;
    }
    return true;
  };
  // A step, a notch or the end of the shape within `span` columns of X, at
  // the depth of the line: an edge the light slides along, not a lit one.
  const walled = (X, T, span) => {
    for (let side = -1; side <= 1; side += 2) {
      for (let dx = 0, c0 = X; dx < span; dx++, c0 += side) {
        const c1 = c0 + side;
        if (c1 < 0 || c1 >= nx) return true;
        const lo = Math.min(front[c0], front[c1]);
        const hi = Math.max(front[c0], front[c1]);
        if (Number.isNaN(lo + hi)) return true;
        if (hi - lo > STREAK.wall && T > lo - 0.5 && T < hi + 0.5) return true;
      }
    }
    return false;
  };

  // The columns that carry the streak: the edge faces the light, the line
  // is not swinging round an inside corner (there it is measured from one
  // and the same edge point for a while, and would end in a hook), the
  // shape goes on behind the edge, and there is room: `far` from every
  // other edge, and the streak's own half and a clear step from the shadow.
  // Half a scratch pixel is added to each distance, to err on the safe side.
  const W = Math.max(2, Math.round(1.5 * k)); // slopes are taken over this many columns
  const steep = Math.sqrt(1 / STREAK.facing ** 2 - 1) * W;
  const lit = new Uint8Array(nx);
  for (let X = W; X < nx - W; X++) {
    const T = line[X];
    if (!(Math.abs(T - line[X - W]) <= steep && Math.abs(line[X + W] - T) <= steep)) continue;
    if (from[X + W] - from[X - W] < W) continue;
    const behind = front[X] + reach * k;
    if (behind >= ny || a[Math.floor(behind) * row + X * 4 + 3] < 128) continue;
    if (walled(X, T, Math.ceil(far * k + 0.5)) || !roomy(X, T, far * k + 0.5)) continue;
    if (shade > 0 && !roomy(X, T + shade * k, (l / 2 + STREAK.clear) * k + 0.5)) continue;
    lit[X] = 1;
  }

  // One smooth stroke for each run of lit columns. A run gives up half a
  // line width at each end to its round cap, and a run too short to read as
  // a streak is dropped.
  const cap = Math.round((l / 2) * k);
  const least = Math.max(2 * l, 5) * k;
  const step = Math.max(1, Math.round(2 * k));
  const at = (X) => {
    const s = s0 + (X + 0.5) / k;
    const t = t0 + line[X] / k;
    return [s * vx + t * ux - box[0], s * vy + t * uy - box[1]];
  };
  let out = null;
  for (let X = 0; X < nx; X++) {
    if (!lit[X]) continue;
    let end = X;
    // Close gaps of a column or two: they are noise, not a break in the edge.
    while (end + 1 < nx && (lit[end + 1] || (end + W < nx && lit[end + W] && !Number.isNaN(line[end + 1])))) end++;
    let head = X + cap;
    let tail = end - cap;
    X = end;
    // A streak that turns a corner and stops soon after reads as a hook:
    // the short arm goes. The corner is the point farthest off the straight
    // line between the ends.
    const hx = tail - head;
    const hy = line[tail] - line[head];
    let bend = head;
    let off = 0;
    for (let P = head + 1; P < tail; P++) {
      const o = Math.abs((P - head) * hy - (line[P] - line[head]) * hx);
      if (o > off) {
        off = o;
        bend = P;
      }
    }
    if (bend > head) {
      const ax = head - bend;
      const ay = line[head] - line[bend];
      const bx = tail - bend;
      const by = line[tail] - line[bend];
      const la = Math.hypot(ax, ay);
      const lb = Math.hypot(bx, by);
      if (ax * bx + ay * by > -0.7071 * la * lb) {
        // The arms meet at less than 135 degrees.
        if (la < STREAK.arm * l * k && lb >= 2 * la) head = bend;
        else if (lb < STREAK.arm * l * k && la >= 2 * lb) tail = bend;
      }
    }
    if (tail - head < least) continue;
    const pts = [];
    for (let P = head; P < tail; P += step) pts.push(at(P));
    pts.push(at(tail));
    out = out || new Path2D();
    traceSmooth(out, pts, false);
  }
  return out;
}

const q2 = (v) => Math.round(v * 100) / 100;

// A short text that is the same for any two shape.*() paths of one form and
// size, wherever they lie; null for a path that cannot be told that way (a
// hand-built Path2D, or a shape of very many points).
function sigOf(path) {
  if (path.sig !== undefined) return path.sig;
  const g = path.geo;
  const b = path.bounds;
  let s = null;
  if (g && b) {
    const kind = g[0];
    if (kind === "r") s = `r${q2(b[2])},${q2(b[3])}`;
    else if (kind === "o") s = `o${q2(b[2])},${q2(b[3])},${q2(g[1])}`;
    else if (kind === "e") s = `e${q2(g[1])},${q2(g[2])},${Math.round(g[3] * 1e4)}`;
    else if (g[1].length <= 24) {
      s = kind + (g[2] === false ? "-" : "");
      for (const v of g[1]) {
        s += `${q2(v[0] - b[0])},${q2(v[1] - b[1])}`;
        if (kind === "l") s += `,${q2(v[2])},${q2(v[3] ?? v[2])}`;
        s += ";";
      }
    }
  }
  path.sig = s;
  return s;
}

// Streaks already traced, so that a shape drawn every frame is looked at
// once: by form for shape.*() paths (which are usually built afresh for
// each frame, and may be anywhere), by the Path2D itself for the rest.
const streaksByForm = new Map();
const streaksByPath = new WeakMap();

// The streak of `path` as [centre line, x, y]: stroke the line from (x, y).
// Null if there is none.
function streakOf(ctx, path, box, ux, uy, gap, l, reach, far, shade) {
  const ask = `${ux.toFixed(3)},${uy.toFixed(3)},${gap},${l},${reach},${far},${shade}`;
  const form = box && box === path.bounds ? sigOf(path) : null;
  if (form !== null) {
    const key = `${form}|${ask}`;
    let streak = streaksByForm.get(key);
    if (streak === undefined) {
      streak = traceStreak(path, box, ux, uy, gap, l, reach, far, shade);
      if (streaksByForm.size >= STREAK.kept) streaksByForm.delete(streaksByForm.keys().next().value);
      streaksByForm.set(key, streak);
    }
    return streak && [streak, box[0], box[1]];
  }
  const key = `${box ? box.join() : ""}|${ask}`;
  let memo = streaksByPath.get(path);
  if (memo?.has(key)) return memo.get(key);
  let whole = true;
  if (!box) [box, whole] = seenBox(ctx, path);
  const streak = box ? traceStreak(path, box, ux, uy, gap, l, reach, far, shade) : null;
  const found = streak && [streak, box[0], box[1]];
  if (whole) {
    if (!memo || memo.size >= 8) streaksByPath.set(path, (memo = new Map()));
    memo.set(key, found);
  }
  return found;
}

// Highlight streak of an already filled shape: a line of `lightTone`, `l`
// thick with round ends, running `gap` px inside the edge that faces the
// light, on the part of the shape nearest the light (the far `reach` px
// get none) and only where the shape has room for it (see traceStreak).
function lightSide(ctx, path, lightTone, box, ux, uy, gap, l, reach, far, shade) {
  const found = streakOf(ctx, path, box, ux, uy, gap, l, reach, far, shade);
  if (!found) return;
  ctx.save();
  ctx.clip(path);
  ctx.translate(found[1], found[2]);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = l;
  ctx.strokeStyle = lightTone;
  ctx.stroke(found[0]);
  ctx.restore();
}

// Cel-shade a shape: the way EVERY object in the game is shaded.
// Fills `path` flat with `fill`, then (optionally) adds
//   shade  ONE crisp shadow crescent along the lower-right edge,
//   light  one highlight streak just inside the upper-left edge: a line of
//          one width (2 to 4.5 px) with round ends. It follows the edge
//          only where that faces the light, stops short of the far end of
//          long edges by itself, and is left out where the shape is too
//          thin to hold it clear of the shadow.
// Options:
//   fill    flat base colour (opaque). Default paper.
//   shade   shadow colour, or `true` for the next darker palette tone of
//           `fill` (paper -> silver, silver -> ash ...). Default: none.
//   light   highlight colour, or `true` for the next lighter tone. Use
//           C.paper on silver things. Default: none.
//   bounds  [x, y, w, h] of the shape; sizes the shadow and tells the
//           highlight where to look. Paths made with shape.*() carry their
//           own, so you can leave it out. (A path with neither still gets
//           its highlight, found the slow way: by looking at the canvas.)
//   amount  shadow thickness as a fraction of the shape's smaller side
//           (default 0.16, kept between 2.5 and 18 px).
//   depth   shadow thickness in px instead of `amount` (5 px if neither
//           `bounds` nor `depth` is known).
//   gap     how far inside the edge the highlight sits (0 = on the edge).
//           It never sits under the outline, nor less than 2 px clear of
//           it: a gap that small puts the streak against the outline.
//   line    width of the outline the shape gets afterwards, which hides
//           that much of the edge (shapeCel() passes its own; default
//           LINE.prop; 0 for a shape with no outline).
// No outline: follow with ink(), or call shapeCel() to do both.
// Works with any path, including unions of overlapping lobes. The light is
// fixed on screen: the shadow lands on the lower right even inside a
// rotated or mirrored context (see shadowDir). A sprite that is painted once
// and then drawn flipped or spun carries its shading round with it, though:
// paint each facing, or shade it per frame over the sprite.
export function cel(ctx, path, { fill = C.paper, shade = null, light = null, bounds = null, amount = 0.16, depth, gap, line = LINE.prop } = {}) {
  ctx.fillStyle = fill;
  ctx.fill(path);
  const sh = shade === true ? darker(fill) : shade;
  const li = light === true ? lighter(fill) : light;
  if (!sh && !li) return;
  const size = bounds ? Math.min(bounds[2], bounds[3]) : path.size;
  const d = depth ?? (size > 0 ? clamp(amount * size, 2.5, 18) : 5);
  const [ux, uy] = shadowDir(ctx);
  const shaded = sh && sh !== fill;
  if (shaded) shadeSide(ctx, path, fill, sh, 1, ux, uy, d);
  if (li && li !== fill) {
    const l = clamp(d * 0.38, LINE.thin, 4.5);
    // The outline covers its inner half (a union's is drawn behind it and
    // covers nothing). The streak sits against that, or a clear step in.
    const cover = path.union ? 0 : Math.max(0, line) / 2;
    const want = gap ?? clamp(d * 0.55, 2.5, 7);
    const g = want >= cover + STREAK.clear ? want : cover;
    // From every other edge it keeps its own half, what the outline covers
    // there and a clear step; from the shadow, its half and a clear step.
    lightSide(ctx, path, li, bounds || path.bounds, ux, uy, g, l, size > 0 ? size * 0.42 : d * 2.5, l / 2 + cover + STREAK.clear, shaded ? d : 0);
  }
}

// The one-call way to draw a playfield object part: cel() then ink().
// Takes cel()'s options plus
//   line     outline width (default LINE.prop = 4; LINE.small for tiny
//            things, LINE.big for huge ones; 0 for none)
//   outline  outline colour (default ink)
//   shapeCel(ctx, shape.round(x, y, 80, 60, 10), { fill: C.silver, shade: true, light: C.paper });
// A shape.lobes() path (overlapping parts) is outlined from behind instead,
// so no line shows where its lobes overlap.
export function shapeCel(ctx, path, opts = {}) {
  const w = opts.line ?? LINE.prop;
  const color = opts.outline ?? C.ink;
  if (path.union) {
    inkBehind(ctx, path, w, color);
    cel(ctx, path, opts);
  } else {
    cel(ctx, path, opts);
    ink(ctx, path, w, color);
  }
}

// Legacy: fill a path, shade it, ink its outline. Now simply cel() + ink().
// `shade` may be `true`, a colour, or the old hatch options ({ color }).
export function inkShape(ctx, path, r, { fill = C.silver, line = 2.5, shade = null, bounds = null, outline = C.ink } = {}) {
  const sh = shade && typeof shade === "object" ? (shade.color ? mix(fill, shade.color, 0.4) : true) : shade;
  cel(ctx, path, { fill, shade: sh, bounds });
  ink(ctx, path, line, outline);
}

// Flat fill plus ONE crisp, flat shadow band on a named side. Kept for the
// many existing call sites; for new work prefer cel() (light from the upper
// left) and use wash only when the shadow must sit on a particular side.
//   path, fill   the shape and its flat colour (opaque)
//   shade        the darker colour the band leans toward, or null for a
//                plain flat fill
//   dir          side of the band: "down" (default), "right" or "left"
//   strength     0..1: how big and how dark the band is (0.5 gives a band of
//                about 28% of the box in roughly the next darker tone)
//   x, y, w, h   the shape's box; only the side that matters is used (h for
//                "down", w for the others). Without it the band is 6 px.
//   soft: true   the rare background case that really wants a gradient
//                (water depth, mist): fades in over the far half instead.
// The band follows the shape's own edge (a crescent on a ball, a straight
// strip on a box), so it reads as a deliberate shadow shape.
export function wash(ctx, path, fill, shade, { dir = "down", strength = 0.45, x = 0, y = 0, w, h, soft = false } = {}) {
  ctx.fillStyle = fill;
  ctx.fill(path);
  if (!shade) return;
  if (soft) {
    const bw = w ?? 100;
    const bh = h ?? 100;
    let g;
    if (dir === "down") g = ctx.createLinearGradient(0, y, 0, y + bh);
    else if (dir === "right") g = ctx.createLinearGradient(x, 0, x + bw, 0);
    else g = ctx.createLinearGradient(x + bw, 0, x, 0);
    g.addColorStop(0, alpha(shade, 0));
    g.addColorStop(0.45, alpha(shade, 0));
    g.addColorStop(1, shade);
    ctx.save();
    ctx.clip(path);
    ctx.globalAlpha *= strength;
    ctx.fillStyle = g;
    ctx.fillRect(x - 2, y - 2, bw + 4, bh + 4);
    ctx.restore();
    return;
  }
  const size = dir === "down" ? h : w;
  const d = size > 0 ? Math.max(2.5, (0.14 + 0.28 * strength) * size) : 6;
  const a = clamp(0.62 * strength, 0.12, 0.5);
  const ux = dir === "down" ? 0 : dir === "left" ? -1 : 1;
  const uy = dir === "down" ? 1 : 0;
  shadeSide(ctx, path, fill, shade, a, ux, uy, d);
}

// Flat translucent shadow tone over a rectangle: clip to the region you
// want shaded first. (This used to draw hatch lines, then a gradient; the
// cel style wants one flat tone.) `density` and `gap` only nudge how dark
// it is; `angle` and `r` are ignored. For new work prefer rimShade().
export function hatch(ctx, x, y, w, h, r, { color = C.ink, density = 1, gap = 6 } = {}) {
  const a = clamp(0.26 * density * (6 / Math.max(2.5, gap)) ** 0.5, 0.1, 0.45);
  const ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * a;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = ga;
}

// ---------------------------------------------------------------- lines from points

// A clean line through points: straight runs with softly rounded corners.
// No wobble (`r` and `amp` are ignored and kept only so old calls work).
//   w, color   width (default LINE.detail) and colour (default ink)
//   closed     join the last point back to the first
export function pen(ctx, pts, r, { w = LINE.detail, color = C.ink, closed = false } = {}) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = inkWidth(w, color);
  smoothPath(ctx, resample(closed ? [...pts, pts[0]] : pts, 8), false);
  ctx.stroke();
  ctx.restore();
}

// A smooth tapered stroke through points, with round ends: thin at both
// tips and `w` wide in the middle. For branches, paint dabs, blades,
// whiskers. No wobble (`r` and `amp` are ignored).
//   w, color   full width and colour
//   taper      1 = pointed tips (default), 0 = the same width all along
export function brush(ctx, pts, r, { w = 3, color = C.ink, taper = 1 } = {}) {
  const p = spline(pts, 4);
  const n = p.length;
  if (n < 2) return;
  const left = [];
  const right = [];
  let a0 = 0;
  let a1 = 0;
  let h0 = 0;
  let h1 = 0;
  for (let i = 0; i < n; i++) {
    const a = p[Math.max(0, i - 1)];
    const b = p[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const k = 1 - taper + taper * Math.sin(Math.PI * (i / (n - 1))) ** 0.6;
    const hw = (w / 2) * Math.max(0.16, k);
    left.push([p[i][0] - ty * hw, p[i][1] + tx * hw]);
    right.push([p[i][0] + ty * hw, p[i][1] - tx * hw]);
    if (i === 0) {
      a0 = Math.atan2(ty, tx);
      h0 = hw;
    }
    if (i === n - 1) {
      a1 = Math.atan2(ty, tx);
      h1 = hw;
    }
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (const q of left) ctx.lineTo(q[0], q[1]);
  ctx.arc(p[n - 1][0], p[n - 1][1], h1, a1 + Math.PI / 2, a1 - Math.PI / 2, true);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.arc(p[0][0], p[0][1], h0, a0 - Math.PI / 2, a0 + Math.PI / 2, true);
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------- sprite cache

// Sprite cache: paint once on first use, reuse after. Least-recently-used
// entries are dropped beyond `max` so long levels don't hold every sprite.
// The sprite is exactly what `paint(ctx, layer)` draws: nothing is added on
// top (it used to get a paper texture).
const cache = new Map();
export function cached(key, w, h, paint, max = 48) {
  let e = cache.get(key);
  if (e) {
    cache.delete(key);
    cache.set(key, e);
    return e;
  }
  e = makeLayer(w, h, layerRes());
  paint(e.ctx, e);
  cache.set(key, e);
  while (cache.size > max) cache.delete(cache.keys().next().value);
  return e;
}

// No-op, kept so existing calls keep working: the cel style has no paper
// texture. Delete the call when you restyle a file.
export function paperTexture() {}

// ---------------------------------------------------------------- stock parts

// A clean lobed blob with one shadow shape: bushes and tree crowns. A tree
// is this on a stick.
//   cx, cy, rx, ry   centre and radii of the clump
//   fill             flat colour (default silver)
//   dark             the one shadow shape, lower right (default: next
//                    darker tone of `fill`); pass null for none
//   lw, line         outline width and colour. Default: no outline, which
//                    is right for backgrounds. On the playfield pass
//                    lw: LINE.prop, line: C.ink.
// Returns the Path2D of the silhouette.
export function foliage(ctx, cx, cy, rx, ry, r, { fill = C.silver, dark = true, line = C.slate, lw = 0 } = {}) {
  const lobes = [[cx, cy, rx * 0.72, ry * 0.72]];
  const n = clamp(Math.round(5 + (rx + ry) / 40), 5, 8);
  const a0 = r() * TAU;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * TAU + (r() - 0.5) * 0.25;
    const k = 0.42 + r() * 0.1;
    lobes.push([cx + Math.cos(a) * rx * (1 - k), cy + Math.sin(a) * ry * (1 - k), rx * k, ry * k]);
  }
  const p = shape.lobes(lobes);
  if (lw > 0) inkBehind(ctx, p, lw, line);
  cel(ctx, p, { fill, shade: dark, amount: 0.2 });
  return p;
}

// One clean grain line on a board (or nothing on a small one): a single
// straight dash along the longer side. `color` should be a tone or two away
// from the board's fill. Call it once or twice per object at most; it is a
// detail, not a texture.
export function woodGrain(ctx, x, y, w, h, r, color = C.ash) {
  const along = Math.max(w, h);
  const across = Math.min(w, h);
  const u0 = 0.12 + r() * 0.3;
  const u1 = u0 + 0.3 + r() * 0.25;
  const v = 0.35 + r() * 0.3;
  if (along < 28 || across < 5) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = LINE.thin;
  ctx.beginPath();
  if (w >= h) {
    ctx.moveTo(x + w * u0, y + h * v);
    ctx.lineTo(x + w * Math.min(0.9, u1), y + h * v);
  } else {
    ctx.moveTo(x + w * v, y + h * u0);
    ctx.lineTo(x + w * v, y + h * Math.min(0.9, u1));
  }
  ctx.stroke();
  ctx.restore();
}

// A clean board: flat fill, one crisp darker strip along its lower edge
// (right edge when upright), a seam or two on long boards, two nail dots,
// and a clean outline.
//   fill         flat colour (default silver)
//   horizontal   false for an upright board
//   nails        two nail dots, one near each end (default true)
//   line         outline width (default LINE.detail: a board is usually a
//                part of something bigger that gets the 4 px outline)
//   outline      outline, seam and nail colour (default ink; use slate or
//                lighter, with LINE.back, on backgrounds)
//   shade        colour of the darker strip, `true` for the next darker
//                tone of `fill` (default), or null for none
export function plank(ctx, x, y, w, h, r, { fill = C.silver, horizontal = true, nails = true, line = LINE.detail, outline = C.ink, shade = true } = {}) {
  const len = horizontal ? w : h;
  const across = horizontal ? h : w;
  const stripe = shade === true ? darker(fill) : shade;
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (stripe) {
    const s = Math.max(2, across * 0.32);
    ctx.fillStyle = stripe;
    if (horizontal) ctx.fillRect(x, y + h - s, w, s);
    else ctx.fillRect(x + w - s, y, s, h);
  }
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = outline;
  ctx.fillStyle = outline;
  // Seams: where two boards butt together.
  const seams = len > 320 ? 2 : len > 110 ? 1 : 0;
  const u = [r(), r()];
  if (seams) {
    ctx.lineWidth = inkWidth(Math.min(line || LINE.thin, LINE.detail), outline);
    ctx.beginPath();
    for (let i = 0; i < seams; i++) {
      const t = len * ((i + 0.3 + u[i] * 0.4) / seams);
      if (horizontal) {
        ctx.moveTo(x + t, y + 1);
        ctx.lineTo(x + t, y + h - 1);
      } else {
        ctx.moveTo(x + 1, y + t);
        ctx.lineTo(x + w - 1, y + t);
      }
    }
    ctx.stroke();
  }
  if (nails && across >= 7 && len >= 30) {
    const nr = clamp(across * 0.13, 1.4, 2.6);
    const inset = Math.max(6, across * 0.5);
    for (const t of [inset, len - inset]) {
      ctx.beginPath();
      if (horizontal) ctx.arc(x + t, y + h * 0.36, nr, 0, TAU);
      else ctx.arc(x + w * 0.36, y + t, nr, 0, TAU);
      ctx.fill();
    }
  }
  if (line > 0) {
    ctx.lineWidth = inkWidth(line, outline);
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();
}

// A bold two-tone rope along a line of points: an ink casing, a light core
// and a few clean strand ticks. Three or more points give a smooth curve.
//   w   width of the light core. The casing adds the rope's outline on
//       each side of it, in the weight of the props a rope hangs from,
//       lashes or sticks out of: LINE.small (3 px) on a rope of 4.5 px or
//       more, LINE.prop (4 px) on a hawser of 8 px or more. A thin rope
//       (under 4.5 px) stays thin: 2 px a side and no strand ticks, which
//       at that size would only be noise.
//   core, casing   colours (default silver inside ink)
export function rope(ctx, pts, w = 6, { core = C.silver, casing = C.ink } = {}) {
  const p = pts.length < 3 ? pts : spline(pts, 6);
  const side = w < 4.5 ? LINE.thin : w < 8 ? LINE.small : LINE.prop;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
  ctx.strokeStyle = casing;
  ctx.lineWidth = w + side * 2;
  ctx.stroke();
  ctx.strokeStyle = core;
  ctx.lineWidth = w;
  ctx.stroke();
  if (w >= 4.5) {
    // Strand ticks: short slanted marks, evenly spaced along the rope.
    const gap = Math.max(11, w * 2.1);
    ctx.strokeStyle = casing;
    ctx.lineWidth = Math.max(LINE.thin, w * 0.3);
    ctx.lineCap = "butt";
    ctx.beginPath();
    let run = gap / 2;
    for (let i = 0; i < p.length - 1; i++) {
      const [x0, y0] = p[i];
      const [x1, y1] = p[i + 1];
      const d = Math.hypot(x1 - x0, y1 - y0);
      if (!d) continue;
      const tx = (x1 - x0) / d;
      const ty = (y1 - y0) / d;
      for (; run < d; run += gap) {
        const cx = x0 + tx * run;
        const cy = y0 + ty * run;
        const ax = (-ty * 0.5 - tx * 0.42) * w;
        const ay = (tx * 0.5 - ty * 0.42) * w;
        ctx.moveTo(cx - ax, cy - ay);
        ctx.lineTo(cx + ax, cy + ay);
      }
      run -= d;
    }
    ctx.stroke();
  }
  ctx.restore();
}

// A fat round post seen from the side: flat fill, ONE shadow band down its
// right side, a clean outline and (optionally) a lit oval cap on top.
//   cx, top, bottom, w   centre x, top y, bottom y and width
//   cap       draw the end-grain cap (default true)
//   fill      flat colour (default silver); shade: the band's colour
//             (default: next darker tone), or null
//   line, outline   outline width and colour. Default LINE.prop in ink (a
//             playfield post). For a background post pass a lighter
//             outline (slate or paler) and LINE.back, or line: 0.
export function piling(ctx, cx, top, bottom, w, r, { cap = true, fill = C.silver, shade = true, line = LINE.prop, outline = C.ink } = {}) {
  const x = cx - w / 2;
  const band = shade === true ? darker(fill) : shade;
  const p = shape.rect(x, top, w, bottom - top);
  ctx.fillStyle = fill;
  ctx.fill(p);
  if (band) {
    ctx.fillStyle = band;
    ctx.fillRect(x + w * 0.62, top, w * 0.38, bottom - top);
  }
  ink(ctx, p, line, outline);
  if (cap) {
    const e = shape.oval(cx, top, w / 2 + (line > 0 ? 1 : 0), Math.max(3, w * 0.2));
    ctx.fillStyle = lighter(fill);
    ctx.fill(e);
    ink(ctx, e, line, outline);
  }
}
