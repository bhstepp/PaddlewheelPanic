// Inkwell Studio: an animator's studio seen at mouse scale, airy and bright.
//
// Back to front: a flat pale wall with one big window, a few large pinned
// drawings and a shelf of bottles; drafting desks and ceiling lights a
// little nearer; then the playfield of giant desk furniture (drawing boards
// on stacks of books, book blocks, paint strokes that come and go on the
// beat); and in front the flood of spilled ink, this zone's water.
//
// The value plan follows the River's (see ../scenery.js). tone(): 5 paper,
// 4 silver, 3 ash, 2 slate, 1 charcoal, 0 ink.
//   Backdrop   Flat tones, no outlines, nothing darker than ash, and each
//              nearer layer a little darker than the one behind it. The only
//              line is the thin slate pencil on the pinned drawings.
//   Playfield  Paper on top always means "land here". Ledges, blocks, lifts
//              and shelves are paper over silver under one 4 px ink outline;
//              solid ink is kept for what the zone is about: the paint
//              strokes, the ink blots, the brush you duck under and the
//              Captain's roller.
//   Dressing   Tall pieces the hero runs past are a step quieter: see QUIET.
//   Foreground The ink flood is solid ink; what lies in it is charcoal.
import { PALETTE as C } from "../palette.js";
import { CONFIG } from "../../config.js";
import { TAU, LINE, rng, makeLayer, layerRes, cached, shape, cel, shapeCel, ink, inkBehind, rimShade, rope, tone, alpha } from "../ink.js";
import { puff } from "../draw.js";
import { registerChaser } from "../../entities/chasers.js";
import { Chaser, captain } from "../../entities/chaser.js";
import { W, H, paintSky } from "./common.js";

const WATER = CONFIG.waterY;

// ---------------------------------------------------------------- the value plan

const WALL = [[0, tone(4.0)], [0.2, tone(4.4)], [0.5, tone(4.4)], [0.63, tone(4.22)], [1, tone(4.22)]];
const DADO_Y = 456; // the lower wall is a tone darker, like the River's far water
const DADO = tone(3.88);
const RAIL = tone(3.7);
const GLASS = tone(4.66);
const GLINT = tone(4.9);
const FRAME = tone(3.72);
const SILL = tone(3.55);
const SHAFT = alpha(C.paper, 0.26);
const SHEET = tone(4.84);
const CAST = alpha(C.slate, 0.2); // the shadow a pinned sheet casts on the wall
const PEG = tone(4.3);
const PIN = tone(3.1);
const DOODLE = C.slate;
const BOARD = tone(3.7);
const BOTTLE = [tone(3.62), tone(3.82), tone(4.06)]; // dark glass, mid, clear glass
const DESK = tone(3.56);
const DESK_DARK = tone(3.34); // its front edge and legs
const DESK_SHEET = tone(4.15);
const LAMP = tone(3.08);
const LAMP_SHADE = tone(3.3);
const CORD = tone(3.45);
const PLANE = [tone(3.95), tone(3.5)]; // a paper plane against the light: upper wing, under wing
const BIRD = [tone(3.3), tone(4.1), tone(3.7)]; // a pigeon in the air: wings, body, head
const GLOSS = tone(3.7); // the highlight on the ink: light grey, well short of paper
const NEAR = { body: C.charcoal, lit: C.slate, trim: tone(2.7), wood: tone(2.2), shade: tone(1.5) };

// The quiet finish for tall dressing (the same as entities/deco.js): the
// hero's cap and body pass in front of these every few seconds, so they must
// never be as strong as he is or as the things he can stand on. Slate, laid
// flat, is the darkest they go.
const QUIET = { line: LINE.small, ink: C.charcoal, wood: tone(3.5), woodShade: tone(2.9), trim: C.silver, trimShade: tone(3.3), dark: C.slate };

// ---------------------------------------------------------------- helpers

const P = (d) => new Path2D(d);
const hash = (n, k) => Math.abs(Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1;

function dot(ctx, x, y, r, color = C.ink) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function line(ctx, pts, w = LINE.detail, color = C.ink) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.stroke();
}

// A flat shape; `round` softens its corners (the backdrop has no sharp ones).
function flat(ctx, path, color, round = 0) {
  ctx.fillStyle = color;
  ctx.fill(path);
  if (round > 0) ink(ctx, path, round * 2, color);
}

// Paint something clipped to a shape.
function inside(ctx, path, paint) {
  ctx.save();
  ctx.clip(path);
  paint();
  ctx.restore();
}

// Rectangles of one colour clipped to a shape: treads, bands, labels.
function bands(ctx, path, color, ...rects) {
  inside(ctx, path, () => {
    ctx.fillStyle = color;
    for (const r of rects) ctx.fillRect(...r);
  });
}

// A straight bar from one point to another, w0 wide at the start, w1 at the end.
function limb(x0, y0, x1, y1, w0, w1 = w0) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  const nx = -Math.sin(a) / 2;
  const ny = Math.cos(a) / 2;
  return shape.poly([[x0 + nx * w0, y0 + ny * w0], [x1 + nx * w1, y1 + ny * w1], [x1 - nx * w1, y1 - ny * w1], [x0 - nx * w0, y0 - ny * w0]]);
}

// A drop of ink, 2s tall, round (x, y).
const drop = (x, y, s) => P(`M${x} ${y - s}Q${x + s * 0.9} ${y + s / 3} ${x} ${y + s}Q${x - s * 0.9} ${y + s / 3} ${x} ${y - s}Z`);

// A drip hanging `len` px from (x, y), r thick each side, with a round end.
const drip = (x, y, len, r) => P(`M${x - r} ${y}V${y + len}A${r} ${r} 0 0 0 ${x + r} ${y + len}V${y}Z`);

// What every platform of the zone is made of: a silver slab shaded on the
// lower right, a paper tread on top and the tread's front edge. Outline it
// yourself, after whatever else goes on its face.
function slab(ctx, path, x, y, w, tread, depth = 5) {
  cel(ctx, path, { fill: C.silver, shade: C.ash, depth });
  bands(ctx, path, C.paper, [x, y, w, tread]);
  line(ctx, [[x + 2, y + tread], [x + w - 2, y + tread]]);
}

// A piece of dressing in the quiet finish.
const quiet = (ctx, path, fill, shade, depth) => shapeCel(ctx, path, { fill, shade, depth, line: QUIET.line, outline: QUIET.ink });

// Sprite edges are snapped to whole device pixels, so parallax never blurs
// them: these hold the context's horizontal scale and shift for the frame.
let gridScale = 1;
let gridShift = 0;

function readGrid(ctx) {
  const m = ctx.getTransform?.();
  gridScale = m?.a || 1;
  gridShift = m?.e || 0;
}

// Draw sprites that repeat every `period` px along a parallax layer.
// items: [[layer, x, y], ...].
function scatter(ctx, items, offset, period) {
  for (const [lay, x, y] of items) {
    let sx = ((((x - offset) % period) + period) % period) - period;
    for (; sx < W; sx += period) {
      if (sx + lay.w > 0) ctx.drawImage(lay.canvas, (Math.round(sx * gridScale + gridShift) - gridShift) / gridScale, y, lay.w, lay.h);
    }
  }
}

// ---------------------------------------------------------------- the backdrop, painted once

const FAR_W = 2400; // the wall: parallax 0.1
const MID_W = 2600; // desks and ceiling lights: parallax 0.35
const FRONT_W = 2100; // a pencil and a brush in the flood: parallax 1.35

let L = null;

function paintAll() {
  const res = layerRes();
  const layer = (w, h, paint) => {
    const lay = makeLayer(w, h, res);
    paint(lay.ctx);
    return lay;
  };
  const light = layer(140, 90, paintCeilingLight);
  L = {
    wall: paintSky(res, H, WALL, 0, (ctx) => {
      ctx.fillStyle = DADO;
      ctx.fillRect(0, DADO_Y, W, H - DADO_Y);
      ctx.fillStyle = RAIL;
      ctx.fillRect(0, DADO_Y, W, 5);
    }),
    far: [
      [layer(560, 248, paintShafts), 716, 372],
      [layer(460, 350, paintWindow), 700, 34],
      [layer(180, 220, (c) => paintSheet(c, 0, -0.035)), 200, 96],
      [layer(300, 130, paintWallShelf), 1290, 172],
      [layer(180, 220, (c) => paintSheet(c, 1, 0.03)), 1700, 104],
      [layer(180, 220, (c) => paintSheet(c, 2, -0.02)), 2060, 90],
    ],
    mid: [[layer(520, 400, (c) => paintDesk(c, false)), 820, 226], [layer(520, 400, (c) => paintDesk(c, true)), 2120, 226], ...[150, 800, 1450, 2100].map((x) => [light, x, 0])],
    front: [[layer(480, 120, paintPencil), 240, 600], [layer(420, 120, paintBrush), 1340, 600]],
    wings: [P("M24 2L-22 -11L-9 1Z"), P("M24 2L-9 1L-15 11Z")],
  };
}

// The big window: an arched frame, six plain panes and two glints that
// slant across the whole of it.
function paintWindow(ctx) {
  flat(ctx, P("M14 328V62Q230 -38 446 62V328Z"), FRAME, 2);
  inside(ctx, P("M30 316V70Q230 -18 430 70V316Z"), () => {
    ctx.fillStyle = GLASS;
    ctx.fillRect(0, 0, 460, 350);
    flat(ctx, P("M250 0h44L64 350H20ZM316 0h16L102 350H86Z"), GLINT);
    flat(ctx, P("M158 0h8v350h-8ZM294 0h8v350h-8ZM0 164h460v8H0Z"), FRAME);
  });
  flat(ctx, shape.round(4, 326, 452, 15, 5), SILL);
}

// Light from the window falling across the lower wall: three flat bands.
function paintShafts(ctx) {
  for (let x = 0; x < 400; x += 136) flat(ctx, P(`M${x} 0h128l150 248h-128Z`), SHAFT);
}

// What is pencilled on the pinned sheets, one simple doodle each:
// [its lines, its ovals as [x, y, rx, ry, turn]].
const DOODLES = [
  // A walk in three poses.
  ["M-40 -25l2 33l-13 28m13 -28l11 28M-50 -8l11 -8l11 10M0 -25l2 33l-1 28m1 -28l9 14l-6 11M-10 -6l11 -10l11 8M40 -25l2 33l11 28m-11 -28l-11 28M30 -4l11 -12l11 6M-58 38H58", [[-40, -34, 9], [0, -34, 9], [40, -34, 9]]],
  // A bouncing ball: its hops, and the ball squashing where it lands.
  ["M-58 40H58M-50 -36Q-32 -36 -27 36Q-4 -52 19 36Q36 -16 53 36", [[-50, -36, 9], [-27, 32, 13, 6], [-4, -8, 9], [12, 15, 7, 10.5, -0.3], [36, 10, 8]]],
  // A circle construction: a ball with its centre lines, a body, a line of action.
  ["M-2 -52Q16 -18 -2 16M-36 -18Q-2 -6 32 -18M-34 56Q-8 10 36 -54", [[-2, -18, 34], [8, 40, 22, 17]]],
];

// A large sheet of animation paper pinned to the wall.
function paintSheet(ctx, kind, tilt) {
  ctx.translate(90, 110);
  ctx.rotate(tilt);
  ctx.fillStyle = CAST;
  ctx.fillRect(-61, -79, 132, 168);
  ctx.fillStyle = SHEET;
  ctx.fillRect(-66, -84, 132, 168);
  // The peg holes along the bottom, and the pin.
  flat(ctx, P("M-44 70h16v5h-16ZM28 70h16v5h-16Z"), PEG);
  dot(ctx, 0, 72.5, 3.5, PEG);
  dot(ctx, 0, -74, 5, PIN);
  const [lines, ovals] = DOODLES[kind];
  const doodle = P(lines);
  for (const [x, y, rx, ry = rx, turn = 0] of ovals) {
    doodle.moveTo(x + rx * Math.cos(turn), y + rx * Math.sin(turn));
    doodle.ellipse(x, y, rx, ry, turn, 0, TAU);
  }
  ctx.translate(0, -6);
  ink(ctx, doodle, LINE.thin, DOODLE);
}

// A shelf on the wall with a row of ink bottles and jars: flat shapes.
function paintWallShelf(ctx) {
  const [dark, mid, clear] = BOTTLE;
  // Each stands on y = 98: [x, width, height, neck width, glass, stopper].
  for (const [x, w, h, neck, glass, top] of [[26, 48, 44, 18, dark, mid], [88, 34, 64, 28, clear, dark], [136, 54, 34, 16, mid, dark], [204, 28, 54, 12, dark, mid], [244, 32, 28, 26, clear, mid]]) {
    flat(ctx, shape.round(x, 98 - h, w, h, Math.min(9, w * 0.3)), glass);
    flat(ctx, shape.rect(x + w / 2 - neck / 2, 86 - h, neck, 14), glass);
    flat(ctx, shape.round(x + w / 2 - neck / 2 - 3, 78 - h, neck + 6, 9, 3), top);
  }
  // A label on the first, and what is left in two of the jars.
  flat(ctx, P("M36 68h28v16h-28Z"), clear);
  flat(ctx, P("M88 72h34v22h-34ZM244 86h32v9h-32Z"), mid);
  flat(ctx, P("M12 98h276v11h-276ZM40 109h18l-18 16ZM242 109h18v16Z"), BOARD, 1);
}

// A drafting desk: a big slanted board on two legs with a sheet of paper on
// it, and a lamp (or, mirrored, a stool) beside it. Its feet are at y = 400.
function paintDesk(ctx, mirror) {
  if (mirror) {
    ctx.translate(520, 0);
    ctx.scale(-1, 1);
  }
  flat(ctx, P("M78 268h26l-12 132h-22ZM376 268h26l8 132h-22ZM82 330h318v12h-318Z"), DESK_DARK, 1);
  flat(ctx, P("M72 150h326l42 112h-400Z"), DESK, 3);
  flat(ctx, P("M40 262h400v15h-400Z"), DESK_DARK, 2);
  flat(ctx, P("M156 170h160l20 70h-192Z"), DESK_SHEET, 1);
  if (mirror) {
    flat(ctx, P("M456 312h10l-6 88h-10ZM490 312h10l6 88h-10Z"), DESK_DARK, 1);
    flat(ctx, shape.round(446, 300, 64, 13, 6), DESK_DARK);
  } else {
    // The lamp, clamped to the far corner: two arms, a shade and its bulb.
    ink(ctx, P("M392 152L430 78L356 30"), 7, LAMP);
    dot(ctx, 430, 78, 7, LAMP);
    flat(ctx, P("M366 14L344 42L306 44L318 76L372 52Z"), LAMP, 4);
    dot(ctx, 322, 62, 9, GLASS);
  }
}

// A ceiling light: a cord, a round shade and the glow of its bulb.
function paintCeilingLight(ctx) {
  ctx.fillStyle = CORD;
  ctx.fillRect(68, 0, 4, 30);
  dot(ctx, 70, 64, 15, C.paper);
  flat(ctx, P("M22 62Q70 -6 118 62Z"), LAMP_SHADE, 2);
  flat(ctx, shape.round(18, 59, 104, 7, 3.5), LAMP);
}

// A giant pencil lying in the flood, its point up to the right. Nothing in
// the foreground rises above y = 612: it stays under everything played on.
function paintPencil(ctx) {
  ctx.translate(8, 128);
  ctx.rotate(-0.21);
  flat(ctx, P("M-20 -24h390v48h-390Z"), NEAR.body);
  flat(ctx, P("M-20 -24h390v15h-390Z"), NEAR.lit);
  flat(ctx, P("M370 -24l80 24l-80 24Z"), NEAR.trim);
  flat(ctx, P("M370 0h80l-80 24Z"), NEAR.wood);
  flat(ctx, P("M426 -7.2l24 7.2l-24 7.2Z"), NEAR.body);
}

// A giant brush lying the other way, its tip up to the left.
function paintBrush(ctx) {
  ctx.translate(404, 130);
  ctx.rotate(Math.PI + 0.25); // +y is now up on screen: the lit side
  flat(ctx, P("M-30 -16L232 -12V12L-30 16Z"), NEAR.body);
  flat(ctx, P("M-30 5L232 4V12L-30 16Z"), NEAR.lit);
  flat(ctx, P("M230 -15h62v30h-62Z"), NEAR.trim);
  flat(ctx, P("M244 -15h5v30h-5ZM272 -15h5v30h-5Z"), NEAR.body);
  const tip = P("M292 -15Q336 -22 374 2Q334 20 292 15Z");
  flat(ctx, tip, NEAR.lit);
  bands(ctx, tip, NEAR.shade, [280, -30, 110, 28]);
}

// ---------------------------------------------------------------- the backdrop, per frame

// Two paper planes sail across the studio, high up: the gulls of this zone.
function drawPlanes(ctx, camX, g) {
  const span = W + 300;
  for (let i = 0; i < 2; i++) {
    const swing = g.time * 0.8 + i * 2.4;
    ctx.save();
    ctx.translate(((((i * 700 + 380 - camX * 0.22 + g.time * (22 + i * 9)) % span) + span) % span) - 150, 150 + i * 74 + Math.sin(swing) * 16);
    ctx.rotate(Math.cos(swing) * 0.12);
    ctx.scale(1 + i * 0.3, 1 + i * 0.3);
    flat(ctx, L.wings[0], PLANE[0]);
    flat(ctx, L.wings[1], PLANE[1]);
    ctx.restore();
  }
}

export function drawBackground(ctx, camX, g) {
  if (!L) paintAll();
  readGrid(ctx);
  ctx.drawImage(L.wall.canvas, 0, 0, W, H);
  scatter(ctx, L.far, camX * 0.1, FAR_W);
  drawPlanes(ctx, camX, g);
  scatter(ctx, L.mid, camX * 0.35, MID_W);
}

// The surface of the ink: thick, so it rolls slowly.
const SURFACE = WATER + 6;
const surface = (wx, t) => SURFACE + Math.sin(wx * 0.012 + t * 1.3) * 2.2 + Math.sin(wx * 0.031 - t * 0.9) * 1.1;
const BUBBLE = 330; // one bubble in every stretch this long
const STREAK = 470; // and one long and one short streak of highlight in this

// The ink flood: solid ink, slow bubbles that swell and burst into a few
// bold drops, and one crisp broken highlight just under the surface.
function drawFlood(ctx, camX, g) {
  const t = g.time;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.moveTo(-16, H);
  for (let sx = -16; sx <= W + 16; sx += 16) ctx.lineTo(sx, surface(sx + camX, t));
  ctx.lineTo(W + 16, H);
  ctx.closePath();
  const glints = [];
  for (let cell = Math.floor(camX / BUBBLE) - 1; cell * BUBBLE - camX < W + 40; cell++) {
    const h1 = hash(cell, 1);
    const h2 = hash(cell, 2);
    const wx = cell * BUBBLE + h1 * BUBBLE * 0.7;
    const u = (((t / (3.2 + h2 * 2.2) + h1 * 7) % 1) + 1) % 1;
    const sx = wx - camX;
    const sy = surface(wx, t);
    if (u < 0.78) {
      // Swelling.
      const r = (7 + h2 * 8) * Math.sin((u / 0.78) * Math.PI * 0.5) ** 0.7;
      ctx.moveTo(sx + r, sy + r * 0.3);
      ctx.arc(sx, sy + r * 0.3, r, 0, TAU);
      if (r > 7) glints.push([sx, sy + r * 0.3, r - 3.4]);
    } else if (u < 0.94) {
      // Burst: three drops thrown up, falling back.
      const k = (u - 0.78) / 0.16;
      for (const a of [-0.75, 0.05, 0.8]) {
        const dx = sx + Math.sin(a) * (5 + 20 * k);
        const dy = sy - Math.cos(a) * 58 * k + 52 * k * k;
        const r = 4.2 * (1 - k * 0.45);
        ctx.moveTo(dx + r, dy);
        ctx.arc(dx, dy, r, 0, TAU);
      }
    }
  }
  ctx.fill();
  ctx.strokeStyle = GLOSS;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (const [x, y, r] of glints) {
    ctx.moveTo(x + r * Math.cos(Math.PI * 1.12), y + r * Math.sin(Math.PI * 1.12));
    ctx.arc(x, y, r, Math.PI * 1.12, Math.PI * 1.46);
  }
  ctx.stroke();
  // The highlight follows the surface and drifts along it.
  const off = camX + t * 9;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let cell = Math.floor(off / STREAK) - 1; cell * STREAK - off < W; cell++) {
    const x0 = cell * STREAK - off + hash(cell, 5) * 90;
    const long = 170 + hash(cell, 6) * 120;
    for (const [a, b] of [[x0, x0 + long], [x0 + long + 38, x0 + long + 74 + hash(cell, 7) * 30]]) {
      ctx.moveTo(a, surface(a + camX, t) + 10);
      for (let sx = a + 14; sx < b + 14; sx += 14) ctx.lineTo(Math.min(sx, b), surface(Math.min(sx, b) + camX, t) + 10);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function drawForeground(ctx, camX, g) {
  if (!L) paintAll();
  readGrid(ctx);
  drawFlood(ctx, camX, g);
  scatter(ctx, L.front, camX * 1.35, FRONT_W);
}

// ---------------------------------------------------------------- ledges: drawing boards on stacks of books

const SLAB = 24; // board thickness
const TREAD = 9; // the paper strip on top: the surface you walk on
const SHADOW = 13; // the flat dark band right under the board

// A fat book lying flat, seen spine-on: one rounded slab with two bands of
// a second tone near each end. Outline it yourself.
function book(ctx, p, fill, shade, trim) {
  const [x, y, w, h] = p.bounds;
  cel(ctx, p, { fill, shade, depth: Math.min(7, h * 0.2) });
  bands(ctx, p, trim, [x + 8, y, 6, h], [x + 18, y, 3, h], [x + w - 14, y, 6, h], [x + w - 21, y, 3, h]);
}

// Paint a ledge once: a drawing board with a paper top and a few ruler
// ticks on its edge, laid across piles of fat books that stand in the ink.
// The board's top left corner is at (6, 6); `depth` is how far the ink is
// below its top.
function paintLedge(ctx, w, depth) {
  const r = rng(w * 7 + 17);
  const under = 6 + SLAB;
  const n = w < 300 ? 1 : Math.max(2, Math.round(w / 420) + 1);
  const inset = Math.min(64, w * 0.25);
  const tops = []; // where each book of a pile starts, from the board down
  for (let y = under - 6; y < depth + 2; y += 44) tops.push(y);
  for (let i = 0; i < n; i++) {
    const cx = n > 1 ? 6 + inset + ((w - inset * 2) * i) / (n - 1) : 6 + w / 2;
    const wide = Math.min(w - 8, r.range(100, 116));
    // From the bottom up, alternately wide and narrow.
    for (let k = tops.length - 1; k >= 0; k--) {
      const bw = k % 2 ? wide : wide - r.range(14, 22);
      const p = shape.round(cx - bw / 2 + (k ? 0 : r.range(-5, 5)), tops[k], bw, (tops[k + 1] ?? depth + 36) - tops[k], 6);
      inkBehind(ctx, p);
      book(ctx, p, k % 2 ? tone(3.5) : C.silver, k % 2 ? tone(2.9) : C.ash, (i + k) % 2 ? C.slate : k % 2 ? C.silver : C.ash);
    }
  }
  // The board's shadow: one flat dark band across everything under it.
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(13, under - 2, w - 14, SHADOW + 2);
  const board = shape.round(6, 6, w, SLAB, 6);
  slab(ctx, board, 6, 6, w, TREAD);
  // A strip of six bold ruler ticks here and there along its edge.
  let ticks = "";
  for (let x = r.range(46, 76); x < w - 94; x += r.range(300, 420)) {
    for (let k = 0; k < 6; k++) ticks += `M${x + k * 13} ${6 + TREAD}v${k % 5 ? 6 : 10.5}`;
  }
  ink(ctx, P(ticks), LINE.small);
  ink(ctx, board);
}

// A giant pushpin stuck in each end of a board. Painted in a 40 x 48 box,
// its foot on y = 44; the top (where a pigeon perches) is 26 px up.
function paintPushpin(ctx) {
  shapeCel(ctx, shape.rect(14, 26, 12, 14), { fill: C.silver, shade: C.ash, depth: 4 });
  shapeCel(ctx, shape.round(6, 35, 28, 9, 4.5), { fill: C.paper, shade: C.silver, depth: 3 });
  shapeCel(ctx, shape.round(8, 18, 24, 11, 5.5), { fill: C.paper, shade: C.silver, depth: 3.5 });
}

function ledge(ctx, d, g) {
  const depth = WATER - d.y;
  const spr = cached(`st:board:${d.w}:${depth}`, d.w + 12, depth + 42, (c) => paintLedge(c, d.w, depth));
  ctx.drawImage(spr.canvas, d.x - 6, d.y - 6, spr.w, spr.h);
  // The pushpins stand on the board's top line and bounce on the beat.
  const pin = cached("st:pushpin", 40, 48, paintPushpin);
  const s = 1 + (g?.beat ?? 0) * 0.1;
  for (const px of [d.x + 16, d.x + d.w - 16]) {
    ctx.save();
    ctx.translate(px, d.y);
    ctx.scale(1 / Math.sqrt(s), s);
    ctx.drawImage(pin.canvas, -20, -44, 40, 48);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- blocks: stacked books

// Two fat books: the top one paper (you land on it) and a little wider than
// the silver one under it, so a pile of blocks is a pile of books. A
// breakable block is the same two books come apart: askew, the dark gap
// showing, and a bold crack from top to bottom, as on every breakable block
// in the game.
function paintBooks(ctx, w, h, breakable) {
  ctx.translate(4, 4);
  const hb = Math.round(h / 2);
  if (!breakable) {
    const low = shape.round(5, hb - 2, w - 10, h - hb + 2, 6);
    const high = shape.round(0, 0, w, hb, 6);
    inkBehind(ctx, low);
    book(ctx, low, C.silver, C.ash, C.slate);
    inkBehind(ctx, high);
    book(ctx, high, C.paper, C.silver, C.ash);
    return;
  }
  const box = shape.round(0, 0, w, h, 6);
  flat(ctx, box, C.ink);
  inside(ctx, box, () => {
    for (const [i, y, bh] of [[0, 0, hb], [1, hb, h - hb]]) {
      ctx.save();
      ctx.translate(w / 2, y + bh / 2);
      ctx.rotate(i ? 0.045 : -0.04);
      book(ctx, shape.round(-w / 2 + 3, -bh / 2 + 4, w - 6, bh - 7, 5), i ? C.silver : C.paper, i ? C.ash : C.silver, i ? C.slate : C.ash);
      ctx.restore();
    }
    const zig = [[0.5, 0, 1.5], [0.4, 0.22, 4], [0.6, 0.4, 4.5], [0.41, 0.62, 4], [0.57, 0.8, 3], [0.5, 1, 1.5]];
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    for (const [x, y, half] of zig) ctx.lineTo(w * x - half, h * y);
    for (const [x, y, half] of zig.reverse()) ctx.lineTo(w * x + half, h * y);
    ctx.fill();
    line(ctx, [[w * 0.6, h * 0.4], [w * 0.76, h * 0.36], [w * 0.82, h * 0.44]]);
  });
  ink(ctx, box);
}

function block(ctx, b) {
  const spr = cached(`st:books:${b.w}:${b.h}:${b.breakable}`, b.w + 8, b.h + 8, (c) => paintBooks(c, b.w, b.h, b.breakable));
  ctx.drawImage(spr.canvas, b.x - 4, b.y - 4, spr.w, spr.h);
}

// ---------------------------------------------------------------- crumbling ledge: a cracked pad of paper

// A thin pad of drawing paper, cracked right through and patched with tape:
// it gives way if you linger. Drawn around (0, 0), the middle of its top.
function crumble(ctx, c) {
  const w = c.w;
  const spr = cached(`st:pad:${w}`, w + 24, 44, (k) => {
    k.translate(12, 10);
    const pad = shape.round(0, 0, w, 22, 5);
    slab(k, pad, 0, 0, w, 8, 4);
    ink(k, pad);
    flat(k, P(`M${w / 2 - 8} -1h9l-4 9h10l-8 15h-8l5 -10h-9Z`), C.ink);
    for (const [x, turn] of [[4, -0.2], [w - 4, 0.16]]) {
      k.save();
      k.translate(x, 5);
      k.rotate(turn);
      shapeCel(k, shape.rect(-13, -8, 26, 15), { fill: tone(3.5), shade: C.ash, depth: 3, line: LINE.small });
      k.restore();
    }
  });
  ctx.drawImage(spr.canvas, -w / 2 - 12, -10, spr.w, spr.h);
}

// ---------------------------------------------------------------- hook: a hanging lamp with a pull ring

// The lamp: an enamel shade, its rim and the bulb under it, with a paper
// halo round the whole. Painted in a 120 x 80 box, the top of the shade at
// (60, 10).
function paintHookLamp(ctx) {
  const [shade, rim, bulb] = [P("M52 10H68Q72 36 104 50H16Q48 36 52 10Z"), shape.round(12, 47, 96, 10, 5), P("M46 56a14 14 0 0 0 28 0Z")];
  for (const p of [shade, rim, bulb]) inkBehind(ctx, p, LINE.prop + 3, C.paper);
  for (const p of [shade, rim, bulb]) inkBehind(ctx, p);
  flat(ctx, bulb, C.paper);
  cel(ctx, shade, { fill: C.silver, shade: C.ash, light: C.paper, depth: 7 });
  cel(ctx, rim, { fill: C.paper, shade: C.silver, depth: 3.5 });
  line(ctx, [[22, 47], [98, 47]]);
}

// The pull ring: paper, with a halo, big enough to find in a blink.
// Painted in a 60 x 60 box round (30, 30).
function paintHookRing(ctx) {
  ink(ctx, shape.oval(30, 30, 17), LINE.prop + 6, C.paper);
  shapeCel(ctx, P("M47 30a17 17 0 1 0 -34 0a17 17 0 1 0 34 0M37.5 30a7.5 7.5 0 1 1 -15 0a7.5 7.5 0 1 1 15 0"), { fill: C.paper, shade: C.silver, depth: 4 });
}

function hook(ctx, k, g) {
  const hero = g.hero;
  const sway = hero?.swing?.hook === k ? 0 : Math.sin(g.time * 1.4 + k.x) * 3;
  const cx = k.x + sway * 0.6;
  const rx = k.x + sway;
  const cord = [[k.x, -20], [cx, k.y - 90]];
  const link = [[cx, k.y - 26], [rx, k.y - 14]];
  line(ctx, cord, LINE.prop + 6, C.paper);
  line(ctx, cord, LINE.prop);
  line(ctx, link, LINE.prop + 6, C.paper);
  ctx.drawImage(cached("st:hooklamp", 120, 80, paintHookLamp).canvas, cx - 60, k.y - 102, 120, 80);
  line(ctx, link, LINE.prop);
  ctx.drawImage(cached("st:hookring", 60, 60, paintHookRing).canvas, rx - 30, k.y - 30, 60, 60);
  if (hero && !hero.swing && hero.x < k.x && k.x - hero.x < 420) {
    // "Grab me": rays under the ring, flashing in time.
    const out = 27 + (g.beat ?? 0) * 5;
    const rays = [];
    for (let a = 0.1; a < 1; a += 0.2) rays.push([Math.cos(Math.PI * a), Math.sin(Math.PI * a)]);
    for (const [w, color] of [[LINE.small + 5, C.paper], [LINE.small, C.ink]]) {
      for (const [ux, uy] of rays) line(ctx, [[rx + ux * out, k.y + uy * out], [rx + ux * (out + 9), k.y + uy * (out + 9)]], w, color);
    }
  }
}

// ---------------------------------------------------------------- lift: a painter's palette on two cords

function paintPalette(ctx, w) {
  ctx.translate(6, 6);
  const body = P(`M10 0H${w - 10}Q${w} 0 ${w} 10Q${w} 19 ${w * 0.62} 22Q${w * 0.3} 27 12 25Q0 23 0 11Q0 0 10 0Z`);
  slab(ctx, body, 0, 0, w, 8);
  ink(ctx, body);
  // The thumb hole, and three dabs of paint; the ink one runs.
  flat(ctx, shape.oval(w * 0.19, 16, 9, 4.2), C.ink);
  line(ctx, [[w * 0.44, 16], [w * 0.44, 32]], 6.5);
  [C.ink, C.slate, C.paper].forEach((fill, i) => shapeCel(ctx, shape.oval(w * (0.44 + i * 0.17), 15.5, 6), { fill, line: LINE.detail }));
}

function lift(ctx, l) {
  for (const cx of [l.x + 20, l.x + l.w - 20]) rope(ctx, [[cx, -20], [cx, l.y + 4]], 4);
  const spr = cached(`st:palette:${l.w}`, l.w + 12, 48, (c) => paintPalette(c, l.w));
  ctx.drawImage(spr.canvas, l.x - 6, l.y - 6, spr.w, spr.h);
}

// ---------------------------------------------------------------- beat platform: a stroke of wet ink

// The stroke's parts, w wide with the top edge on y = 0: a body with a round
// start on the left and a dry ragged end on the right, and two fat drips.
const strokes = new Map();
function strokeParts(w) {
  if (!strokes.has(w)) {
    const body = P(`M9 0H${w - 30}Q${w - 8} 0 ${w - 2} 5L${w - 15} 9L${w - 3} 13L${w - 19} 17L${w - 9} 22H12Q0 22 0 11Q0 0 9 0Z`);
    strokes.set(w, [body, drip(w * 0.27, 16, 19, 5.5), drip(w * 0.61, 16, 13, 5.5)]);
  }
  return strokes.get(w);
}

// The stroke, painted in a (w + 16) x 60 box at (8, 8). Wet: solid ink with
// a paper rim and a shine along its top. Flash: the same shape in paper
// with an ink outline, for the blink before it goes.
function paintStroke(ctx, w, flash) {
  const parts = strokeParts(w);
  ctx.translate(8, 8);
  for (const p of parts) inkBehind(ctx, p, flash ? LINE.prop : 3, flash ? C.ink : C.paper);
  for (const p of parts) flat(ctx, p, flash ? C.paper : C.ink);
  if (flash) return;
  flat(ctx, shape.round(11, 4, w * 0.56, 5, 2.5), C.paper);
  flat(ctx, shape.round(w * 0.56 + 20, 4, w * 0.1, 5, 2.5), C.paper);
  dot(ctx, w * 0.66 + 31, 6.5, 2.5, C.paper);
}

function beat(ctx, b, g) {
  const { x, y, w } = b;
  if (b.vis < 0.98) {
    // Gone: a dotted outline shows where it will be, and swells just before
    // it comes back.
    const phase = ((((g.beatCount ?? 0) + b.offset) % b.period) + b.period) % b.period;
    const soon = !b.solid && b.period - phase < 0.25;
    ctx.save();
    ctx.translate(x, y);
    ctx.setLineDash([0.1, 9.4]);
    ink(ctx, strokeParts(w)[0], soon ? 10 : 7.5, C.paper);
    ink(ctx, strokeParts(w)[0], soon ? 6 : 3.6);
    ctx.restore();
  }
  if (b.vis <= 0.02) return;
  // It blinks twice in the half beat before it goes, starting at once.
  const flash = b.warn > 0 && Math.floor(b.warn * 4) % 2 === 0;
  const spr = cached(`st:stroke:${w}:${flash}`, w + 16, 60, (c) => paintStroke(c, w, flash));
  // Brushed on from the left, and wiped away the same way.
  const shown = spr.w * b.vis;
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.solid ? x - 8 : x - 8 + spr.w - shown, y - 8, shown, spr.h);
  ctx.clip();
  ctx.drawImage(spr.canvas, x - 8, y - 8, spr.w, spr.h);
  ctx.restore();
}

// ---------------------------------------------------------------- ghost: a living ink blot

function ghost(ctx, o, g) {
  const t = g.time;
  const limp = o.stun > 0; // whistled: it sags into a harmless grey puddle
  const [sx, sy] = limp ? [1.3, 0.43] : [1, 0.94];
  const pts = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    const r = 28 + Math.sin(a * 3 + t * 3) * 3 + Math.sin(a * 2 - t * 2.2 + o.x0) * 2.5;
    pts.push([Math.cos(a) * r * sx, Math.sin(a) * r * sy]);
  }
  const parts = [shape.smooth(pts)];
  // Two drips swelling under it, the drops that fall from them, and three
  // spatters that hover round its head: a blot, not a note.
  for (let i = 0; i < 2 && !limp; i++) {
    const x = i * 21 - 11;
    const k = (((t * 0.8 + i * 0.5) % 1) + 1) % 1;
    parts.push(drip(x, 12, 15 + 12 * Math.min(1, k * 1.6), 5.5));
    if (k > 0.62) parts.push(shape.oval(x, 40 + ((k - 0.62) / 0.38) ** 2 * 46, 4.6 - (k - 0.62) * 6));
  }
  for (const [a, r] of limp ? [] : [[-2.5, 4.5], [-1.2, 3.6], [-0.35, 5]]) {
    const far = 39 + Math.sin(t * 4 + a * 5) * 3;
    parts.push(shape.oval(Math.cos(a) * far, Math.sin(a) * far, r));
  }
  ctx.save();
  ctx.translate(o.x, o.cy + (limp ? 12 : 0));
  for (const p of parts) inkBehind(ctx, p, 3, C.paper);
  for (const p of parts) flat(ctx, p, limp ? C.slate : C.ink);
  if (limp) {
    // Eyes shut.
    ink(ctx, P("M-15.9 -2a5 5 0 0 0 9.8 0M6.1 -2a5 5 0 0 0 9.8 0"), LINE.detail, C.paper);
  } else {
    // A wet shine, and two glaring eyes that follow the hero.
    flat(ctx, shape.oval(-12, -17, 7, 2.8, -0.5), C.paper);
    const look = (g.hero?.x ?? o.x - 1) < o.x ? -2.2 : 2.2;
    for (const s of [-1, 1]) {
      flat(ctx, shape.oval(s * 9.5, -3, 7, 9), C.paper);
      dot(ctx, s * 9.5 + look, -1.5, 3.4);
      flat(ctx, P(`M${s * 0.5} -14H${s * 18.5}V-10L${s * 0.5} -4.5Z`), C.ink); // the brow
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- shelf: a ruler hung from two clips

function paintRuler(ctx, w) {
  ctx.translate(6, 24);
  ctx.fillStyle = C.charcoal; // its shadow, as under every board
  ctx.fillRect(7, 14, w - 14, 10);
  const board = shape.round(0, 0, w, 18, 5);
  slab(ctx, board, 0, 0, w, 7, 4);
  let ticks = "";
  for (let x = 40, i = 0; x < w - 30; x += 20, i++) ticks += `M${x} 7v${i % 2 ? 4 : 7.5}`;
  ink(ctx, P(ticks), LINE.detail);
  ink(ctx, board);
  // A bulldog clip bites each end; the cords are tied to their loops.
  for (const cx of [16, w - 16]) {
    ink(ctx, shape.oval(cx, -13, 5.5), LINE.small);
    shapeCel(ctx, P(`M${cx - 8} -8h16l3 16h-22Z`), { fill: C.silver, shade: C.ash, depth: 3, line: LINE.small });
  }
}

function shelf(ctx, s) {
  for (const cx of [s.x + 16, s.x + s.w - 16]) rope(ctx, [[cx, -20], [cx, s.y - 17]], 3);
  const spr = cached(`st:ruler:${s.w}`, s.w + 12, 50, (c) => paintRuler(c, s.w));
  ctx.drawImage(spr.canvas, s.x - 6, s.y - 24, spr.w, spr.h);
}

// ---------------------------------------------------------------- bar: a giant brush loaded with ink

// A brush hanging point down from above the screen: its handle, a ferrule
// with two bold bands, and a heavy head of ink-black bristles whose ragged
// tips end exactly at `bottom`. Painted in a (w + 16) wide box whose row 24
// is the top of the screen.
function paintBarBrush(ctx, w, bottom) {
  ctx.translate(8, 24);
  const head = bottom - 132; // where the bristles leave the ferrule
  const neck = head - 52; // the top of the ferrule
  const hw = Math.max(13, w * 0.31);
  const tw = Math.max(10, w * 0.22);
  const handle = P(`M${w / 2 - tw} -24h${tw * 2}L${w / 2 + hw} ${neck + 8}h${-hw * 2}Z`);
  const ferrule = shape.round(0, neck, w, 60, 7);
  const n = Math.max(2, Math.round(w / 24));
  let tips = "";
  for (let i = n; i > 0; i--) tips += `L${(w * (i - 0.5)) / n} ${bottom}L${(w * (i - 1)) / n} ${bottom - 16}`;
  const bristles = P(`M2 ${head}H${w - 2}L${w} ${bottom - 16}${tips}Z`);
  inkBehind(ctx, bristles, 3, C.paper);
  inkBehind(ctx, handle);
  inkBehind(ctx, ferrule);
  cel(ctx, handle, { fill: C.silver, shade: C.ash, depth: Math.max(5, tw * 0.44) });
  flat(ctx, bristles, C.ink);
  cel(ctx, ferrule, { fill: C.silver, shade: C.ash, light: C.paper, depth: Math.max(5, w * 0.12) });
  bands(ctx, ferrule, C.ink, [0, neck + 12, w, 10], [0, neck + 34, w, 10]);
  // The wet shine on the bristles.
  const sx = Math.max(8, w * 0.15);
  flat(ctx, shape.round(sx, head + 22, 6, 46, 3), C.paper);
  dot(ctx, sx + 3, head + 82, 3, C.paper);
}

function bar(ctx, b) {
  const spr = cached(`st:barbrush:${b.w}:${b.y}`, b.w + 16, b.y + 26, (c) => paintBarBrush(c, b.w, b.y));
  ctx.drawImage(spr.canvas, b.x - 8, -24, spr.w, spr.h);
}

// ---------------------------------------------------------------- decorations

// A decoration that never changes: painted once into a w x h sprite whose
// point (ox, oy) stands on the deco's spot.
const still = (key, w, h, ox, oy, paint) => (ctx, d) => ctx.drawImage(cached(key, w, h, paint).canvas, d.x - ox, d.y - oy, w, h);

// An easel with a half-finished landscape: one hill and a sun.
const decoEasel = still("st:easel", 150, 240, 75, 236, (ctx) => {
  ctx.translate(75, 236);
  const frame = [limb(0, -8, 0, -206, 9), limb(-46, 0, -8, -222, 10), limb(46, 0, 8, -222, 10), shape.round(-58, -92, 116, 12, 4)];
  for (const p of frame) inkBehind(ctx, p, QUIET.line, QUIET.ink);
  for (const p of frame) cel(ctx, p, { fill: QUIET.wood, shade: QUIET.woodShade, depth: 4 });
  const canvas = shape.round(-52, -206, 104, 116, 5);
  cel(ctx, canvas, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 8 });
  inside(ctx, canvas, () => {
    flat(ctx, P("M-60 -116Q-24 -152 8 -128Q34 -112 60 -134V-80H-60Z"), QUIET.trimShade);
    dot(ctx, 22, -172, 12, C.paper);
  });
  ink(ctx, canvas, QUIET.line, QUIET.ink);
});

// A giant ink bottle with a quill in it; a drop on the label says what is
// inside.
const decoInkwell = still("st:inkwell", 130, 200, 65, 196, (ctx) => {
  ctx.translate(65, 196);
  line(ctx, [[4, -110], [52, -190]], QUIET.line + 1, QUIET.ink);
  quiet(ctx, P("M13 -128Q16 -186 56 -194Q54 -150 13 -128Z"), QUIET.trim, QUIET.trimShade, 6);
  quiet(ctx, P("M-42 0Q-56 -60 -28 -84L-16 -96V-110H16V-96L28 -84Q56 -60 42 0Z"), QUIET.dark);
  quiet(ctx, shape.round(-22, -122, 44, 14, 5), QUIET.wood, QUIET.woodShade, 4);
  quiet(ctx, shape.round(-26, -62, 52, 36, 6), QUIET.trim, QUIET.trimShade, 5);
  flat(ctx, drop(0, -44, 12), QUIET.ink);
  line(ctx, [[-36, -58], [-33, -34]], LINE.small, C.silver);
});

// A jar of brushes and pencils.
const decoJar = still("st:jar", 90, 150, 45, 146, (ctx) => {
  ctx.translate(45, 146);
  // What stands in it, back to front: [lean, length, is it a pencil].
  [[-0.32, 78, 0], [0.3, 84, 1], [-0.1, 92, 1], [0.12, 74, 0]].forEach(([lean, len, pencil], i) => {
    ctx.save();
    ctx.translate(i * 8 - 12, -46);
    ctx.rotate(lean);
    const shaft = shape.round(-4, -len, 8, len, 2);
    const tip = P(pencil ? `M-4 ${1 - len}L0 ${-len - 13}L4 ${1 - len}Z` : `M-4.5 ${1 - len}Q-7 ${-len - 12} 0 ${-len - 22}Q7 ${-len - 12} 4.5 ${1 - len}Z`);
    inkBehind(ctx, shaft, QUIET.line, QUIET.ink);
    inkBehind(ctx, tip, QUIET.line, QUIET.ink);
    flat(ctx, shaft, i % 2 ? QUIET.trim : QUIET.wood);
    flat(ctx, tip, pencil ? QUIET.trimShade : QUIET.woodShade); // no dark tips at head height
    ctx.restore();
  });
  const jar = shape.round(-30, -64, 60, 64, 10);
  cel(ctx, jar, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 9 });
  bands(ctx, jar, QUIET.trimShade, [-30, -22, 60, 22]);
  line(ctx, [[-20, -52], [-20, -32]], LINE.small, C.paper);
  ink(ctx, jar, QUIET.line, QUIET.ink);
  quiet(ctx, shape.round(-34, -70, 68, 10, 5), QUIET.trim, QUIET.trimShade, 3);
});

// A desk lamp on two jointed arms: at mouse scale it towers. Its dark shade
// hangs above the band the hero's cap travels through.
const decoLamp = still("st:desklamp", 140, 280, 40, 276, (ctx) => {
  ctx.translate(40, 276);
  const arms = [limb(0, -10, -14, -134, 9), limb(-14, -134, 46, -242, 9)];
  for (const p of arms) inkBehind(ctx, p, QUIET.line, QUIET.ink);
  for (const p of arms) cel(ctx, p, { fill: QUIET.wood, shade: QUIET.woodShade, depth: 4 });
  quiet(ctx, shape.oval(-14, -134, 8.5), QUIET.trim, QUIET.trimShade, 3);
  quiet(ctx, shape.round(-32, -15, 64, 15, 7), QUIET.dark);
  quiet(ctx, shape.oval(73, -220, 9), C.paper); // the bulb peeps out under the shade
  quiet(ctx, P("M36 -252Q44 -272 62 -270Q84 -258 96 -228L52 -216Q48 -236 36 -252Z"), QUIET.dark);
});

// A heap of crumpled drawings beside a rolled one: all round shapes, so it
// is never mistaken for a block to jump on.
const scrap = [false, true].map((flip) =>
  still(`st:scrap:${flip}`, 150, 130, 75, 124, (ctx) => {
    if (flip) {
      ctx.translate(150, 0);
      ctx.scale(-1, 1);
    }
    // The roll, lying behind: a tube with a curl showing at its end.
    shapeCel(ctx, shape.round(6, 100, 124, 24, 12), { fill: C.silver, shade: C.ash, depth: 6 });
    shapeCel(ctx, shape.oval(130, 112, 7, 11.5), { fill: C.paper, line: LINE.small });
    dot(ctx, 130, 112, 2.4);
    // Three balls of paper with two creases each: [x, y, radius, fill, shade].
    const r = rng(71);
    for (const [x, y, rad, fill, shade] of [[48, 98, 26, C.silver, C.ash], [96, 102, 22, C.silver, C.ash], [70, 62, 24, C.paper, C.silver]]) {
      const pts = [];
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + r.range(-0.12, 0.12);
        const k = rad * r.range(0.92, 1.14);
        pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k]);
      }
      const ball = shape.poly(pts);
      cel(ctx, ball, { fill, shade, depth: rad * 0.3 });
      line(ctx, [[x - rad * 0.5, y - rad * 0.2], [x - rad * 0.05, y + rad * 0.1], [x + rad * 0.1, y - rad * 0.45]], LINE.thin);
      line(ctx, [[x - rad * 0.05, y + rad * 0.1], [x + rad * 0.4, y + rad * 0.35]], LINE.thin);
      ink(ctx, ball);
    }
  }),
);

// The way out: the screening-room door with a film reel over it, and the
// big camera on its stand beside it.
const decoScreening = still("st:screening", 320, 300, 10, 296, (ctx) => {
  ctx.translate(10, 296);
  const metal = { fill: C.silver, shade: C.ash, depth: 5 };
  const card = { fill: C.paper, shade: C.silver, depth: 5 };
  // The camera stand: a column, a table, and the camera looking down at it.
  shapeCel(ctx, shape.rect(50, -236, 14, 236), metal);
  shapeCel(ctx, shape.round(4, -56, 112, 14, 5), metal);
  shapeCel(ctx, shape.rect(38, -150, 30, 22), metal);
  for (const [x, y, rad] of [[40, -250, 21], [80, -245, 16]]) {
    shapeCel(ctx, shape.oval(x, y, rad), metal);
    dot(ctx, x, y, rad * 0.3);
  }
  const body = shape.round(22, -232, 70, 62, 9);
  cel(ctx, body, { fill: C.charcoal, light: C.slate, depth: 10, gap: 5 });
  ink(ctx, body);
  shapeCel(ctx, shape.round(42, -174, 30, 12, 4), card);
  // The wall, and the door with its round pane.
  const wall = P("M128 0L134 -232H286L292 0Z");
  flat(ctx, wall, C.silver);
  bands(ctx, wall, C.ash, [120, -232, 180, 20]);
  ink(ctx, wall);
  shapeCel(ctx, shape.rect(164, -166, 92, 166), card);
  shapeCel(ctx, shape.oval(210, -112, 21), { fill: C.charcoal });
  line(ctx, [[198, -120], [206, -128]], LINE.small, C.paper);
  dot(ctx, 242, -68, 4);
  // The reel over the door.
  shapeCel(ctx, shape.round(118, -246, 184, 16, 6), card);
  const reel = shape.oval(210, -262, 30);
  cel(ctx, reel, card);
  for (let a = -1.57; a < 4.7; a += TAU / 5) dot(ctx, 210 + Math.cos(a) * 17, -262 + Math.sin(a) * 17, 6.5);
  dot(ctx, 210, -262, 4);
  ink(ctx, reel);
});

// A plump studio pigeon on its perch: a playfield thing. Painted in a
// 64 x 48 box, its feet on (32, 44).
function paintPigeon(ctx) {
  ctx.translate(32, 44);
  line(ctx, [[-3, -9], [-4, 0]]);
  line(ctx, [[4, -9], [5, 0]]);
  const [body, head, beak] = [P("M-25 -13C-18 -33 9 -35 14 -21C16 -9 -4 -5 -13 -8C-18 -9 -22 -11 -25 -13Z"), shape.oval(12, -29, 8), P("M18 -31L27 -27L18 -25Z")];
  for (const p of [body, head, beak]) inkBehind(ctx, p, LINE.small);
  flat(ctx, beak, C.ink);
  cel(ctx, body, { fill: C.silver, shade: C.ash, depth: 6 });
  flat(ctx, head, C.ash);
  // A paper collar, a dark tail bar and the eye.
  bands(ctx, body, C.paper, [4, -30, 5, 14]);
  bands(ctx, body, C.ink, [-27, -17, 9, 8]);
  dot(ctx, 14, -31, 2.6, C.paper);
  dot(ctx, 14.5, -31, 1.3);
}

// Perched (its feet on d.y) it pecks at crumbs. In the air it belongs to
// the backdrop: flat tones, no line, drawn at full size within 48 px of
// (d.x + d.gx, d.y - 24 + d.gy). Deco.draw shrinks and fades it.
function decoPigeon(ctx, d, g) {
  ctx.save();
  if (d.fly) {
    ctx.translate(d.x + d.gx, d.y - 24 + d.gy);
    const f = Math.sin(d.fly * 16) * 10;
    flat(ctx, P(`M-28 ${-f}Q-12 ${-10 - f * 0.4} 0 -2Q12 ${-10 - f * 0.4} 28 ${-f}Q12 4 0 6Q-12 4 -28 ${-f}Z`), BIRD[0]);
    flat(ctx, shape.oval(1, 2, 12, 6.5), BIRD[1]);
    dot(ctx, 12, -1, 5, BIRD[2]);
  } else {
    ctx.translate(d.x, d.y);
    ctx.rotate(Math.max(0, Math.sin(g.time * 5 + d.x)) * 0.14);
    ctx.drawImage(cached("st:pigeon", 64, 48, paintPigeon).canvas, -32, -44, 64, 48);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- the Captain's paint roller

// Vehicle coordinates: x = 0 at its front, y = 0 on the ink; the ledges the
// hero runs on are at y = -80. The huge drum leads. Its front stops 30 px
// short of x = 0, and all that reaches further is the low wave of ink it
// pushes along, so it never covers the hero's footing. The Captain rides in
// a cab on the frame above the drum; the boiler, stack and rear wheel follow.
const DRUM = { x: -122, y: -90, r: 90, band: 24 };
const REAR = { x: -392, y: -48, r: 48, band: 12 };
const CABIN = { x: -134, y: -192 }; // the middle of the cab's floor
const PANE = { x: -48, y: -106, w: 96, h: 56 }; // its window, from there

class PaintRoller extends Chaser {
  smokeOrigins() {
    return [[-330, -270]];
  }

  paint(ctx, g) {
    const t = g.time;
    const beat = g.beat ?? 0;
    // The rear wheel, and the drum: a wet band of ink round a turning wheel.
    wheel(ctx, REAR, this.wheel);
    wheel(ctx, DRUM, this.wheel * 0.5);
    for (const [a0, a1] of [[1.08, 1.36], [1.42, 1.46]]) {
      ctx.beginPath();
      ctx.arc(DRUM.x, DRUM.y, DRUM.r - 9, Math.PI * a0, Math.PI * a1);
      ctx.strokeStyle = C.paper;
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    // Ink runs off the back of the drum: each drop stretches, lets go, falls.
    for (let i = 0; i < 3; i++) {
      const k = (((t * 0.9 + i / 3) % 1) + 1) % 1;
      const x = DRUM.x + Math.cos(2.45 + i * 0.24) * DRUM.r;
      const y = DRUM.y + Math.sin(2.45 + i * 0.24) * DRUM.r;
      if (k < 0.5) line(ctx, [[x, y], [x, y + k * k * 80]], 9 - k * 8);
      dot(ctx, x, y + k * k * 80, 7 * Math.min(1, k * 5) * (1 - k * 0.3));
    }
    // Boiler, stack and frame; then the cab, which nods on the beat.
    ctx.drawImage(cached("st:roller:body", 420, 260, paintRollerBody).canvas, -500, -290, 420, 260);
    ctx.save();
    ctx.translate(CABIN.x, CABIN.y);
    ctx.scale(1 - beat * 0.03, 1 + beat * 0.05);
    ctx.drawImage(cached("st:roller:cab", 160, 180, paintRollerCab).canvas, -80, -170, 160, 180);
    ctx.beginPath();
    ctx.rect(PANE.x + 2, PANE.y + 2, PANE.w - 4, PANE.h - 4);
    ctx.clip();
    captain(ctx, -2, PANE.y + PANE.h, t * (CONFIG.bpm / 120), 1.1);
    ctx.restore();
    // The wave it pushes ahead: low, round, never above the ledge.
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const fx = -5 - i * 11 + Math.sin(t * 8 + i * 1.7) * 2;
      const fr = [5, 8, 12, 10][i] + Math.sin(t * 9 + i * 2.1) * 1.5 + beat * 2;
      ctx.moveTo(fx + fr, 5);
      ctx.arc(fx, 5, fr, 0, TAU);
    }
    ctx.fill();
    // A toot of the whistle: a burst of steam.
    if (this.tootT > 0) {
      const k = 1 - this.tootT / 0.7;
      const grow = Math.min(1, k * 4) * Math.min(1, (1 - k) * 3);
      puff(ctx, [[-91, -370 - k * 22, (10 + k * 12) * grow], [-78 + k * 6, -378 - k * 28, (8 + k * 9) * grow]], C.paper, LINE.small, C.ink, C.silver);
    }
  }
}

// A wheel with a fat ink tyre: a silver disc with four paper quarters that
// turn, one shadow that does not, and a paper hub.
function wheel(ctx, { x, y, r, band }, turn) {
  dot(ctx, x, y, r + LINE.big / 2);
  const ri = r - band;
  const disc = shape.oval(x, y, ri);
  flat(ctx, disc, C.silver);
  ctx.fillStyle = C.paper;
  for (let a = turn; a < turn + TAU - 0.1; a += TAU / 4) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, ri, a, a + TAU / 8);
    ctx.fill();
  }
  rimShade(ctx, disc, alpha(C.ink, 0.22), ri * 0.12, ri * 0.16);
  shapeCel(ctx, shape.oval(x, y, ri * 0.32), { fill: C.paper, line: LINE.big });
  dot(ctx, x, y, ri * 0.11);
}

// Everything that does not turn, but the cab: the frame from the boiler up
// to the cab and forward to the drum's hub, the hub cap, the stack and the
// boiler. Painted in a 420 x 260 box whose corner is at (-500, -290).
function paintRollerBody(ctx) {
  ctx.translate(500, 290);
  const frame = [limb(-250, -146, -186, -214, 18), limb(-250, -108, DRUM.x, DRUM.y, 28, 20), limb(DRUM.x, DRUM.y, CABIN.x, CABIN.y + 2, 24, 30)];
  for (const p of frame) inkBehind(ctx, p, LINE.big);
  for (const p of frame) cel(ctx, p, { fill: C.silver, shade: C.ash, depth: 6 });
  shapeCel(ctx, shape.oval(DRUM.x, DRUM.y, 19), { fill: C.paper, shade: C.silver, depth: 5, line: LINE.big });
  dot(ctx, DRUM.x, DRUM.y, 6.5);
  // The stack: ink, with a flared crown, a sheen and a paper band.
  flat(ctx, P("M-344 -262h28v120h-28Z"), C.ink);
  flat(ctx, shape.round(-352, -272, 44, 14, 5), C.ink);
  flat(ctx, shape.round(-339, -250, 4.5, 96, 2.2), C.slate);
  flat(ctx, P("M-342 -246h24v8h-24Z"), C.paper);
  // The boiler, with two bands.
  const boiler = shape.round(-452, -152, 240, 92, 34);
  cel(ctx, boiler, { fill: C.silver, shade: C.ash, light: C.paper, depth: 14 });
  bands(ctx, boiler, C.ink, [-398, -152, 6, 92], [-286, -152, 6, 92]);
  ink(ctx, boiler, LINE.big);
}

// The cab: a paper box with the Captain's window, a dark dome, a whistle
// and a drop of ink for a badge. Painted in a 160 x 180 box, the middle of
// its floor at (80, 170).
function paintRollerCab(ctx) {
  ctx.translate(80, 170);
  shapeCel(ctx, shape.round(36, -164, 10, 28, 3), { fill: C.silver, shade: C.ash, depth: 3, line: LINE.small });
  flat(ctx, shape.round(32, -170, 18, 8, 3), C.ink);
  const dome = P("M-64 -114Q0 -176 64 -114Z");
  cel(ctx, dome, { fill: C.ink, light: C.slate, bounds: [-64, -145, 128, 33], depth: 9, gap: 5 });
  ink(ctx, dome, LINE.small);
  shapeCel(ctx, shape.round(-56, -116, 112, 116, 7), { fill: C.paper, shade: C.silver, depth: 8, line: LINE.big });
  shapeCel(ctx, shape.round(PANE.x, PANE.y, PANE.w, PANE.h, 6), { fill: C.silver });
  shapeCel(ctx, shape.round(-67, -121, 134, 11, 4.5), { fill: C.silver, shade: C.ash, depth: 3.5 });
  flat(ctx, drop(0, -23.5, 14.5), C.ink);
}

registerChaser("roller", PaintRoller);

export default {
  id: "studio",
  name: "Inkwell Studio",
  decoKinds: ["easel", "inkwell", "jar", "lamp"],
  perch: "pigeon",
  landingSign: "THE SCREENING ROOM",
  fall: { fx: "splash", text: "SPLAT!" },
  chaser: "roller",
  drawBackground,
  drawForeground,
  skins: { ledge, block, crumble, hook, lift, ghost, beat, shelf, bar },
  decos: { easel: decoEasel, inkwell: decoInkwell, jar: decoJar, lamp: decoLamp, stack: (ctx, d) => scrap[d.flip ? 1 : 0](ctx, d), shed: decoScreening, pigeon: decoPigeon },
};
