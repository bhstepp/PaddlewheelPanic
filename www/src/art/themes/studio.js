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
import { TAU, LINE, rng, makeLayer, layerRes, cached, shape, cel, shapeCel, ink, inkBehind, tone, alpha } from "../ink.js";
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
const FRAME = tone(3.92);
const SILL = tone(3.84);
const SHAFT = alpha(C.paper, 0.26);
const SHEET = tone(4.84);
const CAST = alpha(C.slate, 0.2); // the shadow a pinned sheet casts on the wall
const PEG = tone(4.3);
const PIN = tone(3.5);
const DOODLE = C.slate;
const BOARD = tone(3.9);
const BOTTLE = [tone(3.76), tone(3.94), tone(4.14)]; // dark glass, mid, clear glass
const DESK = tone(3.56); // the mid layer: a clear step darker than the wall's things
const DESK_DARK = tone(3.34); // its legs
const DESK_SHEET = tone(4.15);
const JAR = tone(3.38); // the jar of brushes on a desk: one flat silhouette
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

// The one cord everything in the zone hangs from: a bold ink line in a paper
// casing (a thin two-tone rope reads as a pair of rails).
function cord(ctx, pts) {
  line(ctx, pts, LINE.prop + 6, C.paper);
  line(ctx, pts, LINE.prop);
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

const FAR_W = 3200; // the wall: parallax 0.1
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
  const light = layer(140, 140, paintCeilingLight);
  L = {
    wall: paintSky(res, H, WALL, 0, (ctx) => {
      ctx.fillStyle = DADO;
      ctx.fillRect(0, DADO_Y, W, H - DADO_Y);
      ctx.fillStyle = RAIL;
      ctx.fillRect(0, DADO_Y, W, 5);
    }),
    // About 600 px between things on the wall, so a screen holds two of them.
    far: [
      [layer(560, 248, paintShafts), 716, 372],
      [layer(460, 350, paintWindow), 700, 34],
      [layer(180, 220, (c) => paintSheet(c, 0, -0.035)), 240, 96],
      [layer(180, 220, (c) => paintSheet(c, 1, 0.03)), 1640, 104],
      [layer(300, 130, paintWallShelf), 2180, 172],
      [layer(180, 220, (c) => paintSheet(c, 2, -0.02)), 2840, 90],
    ],
    mid: [[layer(520, 470, (c) => paintDesk(c, false)), 820, 156], [layer(520, 470, (c) => paintDesk(c, true)), 2120, 156], ...[150, 1450].map((x) => [light, x, 0])],
    front: [[layer(480, 120, paintPencil), 240, 600], [layer(420, 120, paintBrush), 1340, 600]],
    wings: [P("M24 2L-22 -11L-9 1Z"), P("M24 2L-9 1L-15 11Z")],
  };
}

// The big window: an arched frame with round lower corners, a little out of
// true, six plain panes and two glints that slant across the whole of it.
function paintWindow(ctx) {
  ctx.translate(230, 175);
  ctx.rotate(0.022);
  ctx.translate(-230, -175);
  flat(ctx, P("M14 300V62Q230 -38 446 62V300Q446 328 418 328H42Q14 328 14 300Z"), FRAME, 2);
  inside(ctx, P("M30 298V70Q230 -18 430 70V298Q430 316 412 316H48Q30 316 30 298Z"), () => {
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

// A shelf on the wall with a row of ink bottles and jars: flat shapes. The
// board sags a little in the middle under them.
const sag = (x) => 4 * (1 - ((x - 150) / 138) ** 2);
function paintWallShelf(ctx) {
  const [dark, mid, clear] = BOTTLE;
  // Each stands on the board: [x, width, height, neck width, glass, stopper].
  for (const [x, w, h, neck, glass, top] of [[26, 48, 44, 18, dark, mid], [88, 34, 64, 28, clear, dark], [136, 54, 34, 16, mid, dark], [204, 28, 54, 12, dark, mid], [244, 32, 28, 26, clear, mid]]) {
    ctx.save();
    ctx.translate(0, sag(x + w / 2));
    flat(ctx, shape.round(x, 98 - h, w, h, Math.min(9, w * 0.3)), glass);
    flat(ctx, shape.rect(x + w / 2 - neck / 2, 86 - h, neck, 14), glass);
    flat(ctx, shape.round(x + w / 2 - neck / 2 - 3, 78 - h, neck + 6, 9, 3), top);
    // A label on the first, and what is left in two of the jars.
    if (x === 26) flat(ctx, P("M36 68h28v16h-28Z"), clear);
    if (x === 88) flat(ctx, P("M88 72h34v22h-34Z"), mid);
    if (x === 244) flat(ctx, P("M244 86h32v9h-32Z"), mid);
    ctx.restore();
  }
  flat(ctx, P(`M12 98Q150 106 288 98V109Q150 117 12 109ZM40 ${109 + sag(49)}h18l-18 16ZM242 ${109 + sag(251)}h18v16Z`), BOARD, 1);
}

// A drafting desk: a big slanted board with a bellied front edge and a sheet
// of paper on it, on two legs that splay and widen to the foot, and a jar of
// brushes on its far corner. The board's front edge is 80 px above the
// ledges, clear of where the hero lands; the feet stand in the ink (y = 470;
// the layer's top is 156 px down the screen).
function paintDesk(ctx, mirror) {
  if (mirror) {
    ctx.translate(520, 0);
    ctx.scale(-1, 1);
  }
  flat(ctx, limb(102, 262, 86, 472, 18, 30), DESK_DARK, 2);
  flat(ctx, limb(378, 262, 394, 472, 18, 30), DESK_DARK, 2);
  flat(ctx, P("M74 162H396L438 268Q240 288 42 268Z"), DESK, 3);
  ctx.save();
  ctx.translate(236, 214);
  ctx.rotate(-0.035);
  flat(ctx, P("M-80 -36H78L96 38H-100Z"), DESK_SHEET, 1);
  ctx.restore();
  // A small jar on its far corner, with three thin brushes in it.
  ink(ctx, P("M356 128L349 80M369 128L370 72M380 128L390 84"), 4.5, JAR);
  flat(ctx, P("M346.5 82Q345 72 347 62Q351 71 351.5 81ZM367.5 74Q367 63 370 54Q373 63 372.5 74ZM387.5 86Q389 75 393 67Q394 76 392 88Z"), JAR, 0.5);
  flat(ctx, shape.round(344, 124, 50, 40, 10), JAR, 1);
  flat(ctx, shape.round(340, 120, 58, 9, 4.5), JAR, 1);
}

// A ceiling light: a long cord and a round shade, hung well below the HUD.
function paintCeilingLight(ctx) {
  ctx.fillStyle = CORD;
  ctx.fillRect(68, 0, 4, 100);
  flat(ctx, shape.round(61, 92, 18, 10, 4), LAMP);
  flat(ctx, P("M24 132Q70 64 116 132Z"), LAMP_SHADE, 2);
  flat(ctx, shape.round(20, 128, 100, 8, 4), LAMP);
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

// A fat book lying flat, seen from its head: a rounded slab with one band
// across the spine end and its pages showing at the other, behind one line.
// Outline it yourself.
function book(ctx, p, fill, shade, trim) {
  const [x, y, w, h] = p.bounds;
  const depth = Math.min(7, h * 0.2);
  cel(ctx, p, { fill, shade, depth });
  bands(ctx, p, trim, [x + 9, y, 6, h]);
  bands(ctx, p, C.paper, [x + w - 11, y, 11, h]);
  bands(ctx, p, C.silver, [x + w - 11, y + h - depth, 11, depth]);
  line(ctx, [[x + w - 11, y + 2], [x + w - 11, y + h - 2]]);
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
    // From the bottom up, alternately wide and narrow, and never quite
    // straight: each one sits a little left or right of the one under it.
    for (let k = tops.length - 1; k >= 0; k--) {
      const bw = k % 2 ? wide : wide - r.range(14, 22);
      const p = shape.round(cx - bw / 2 + (k % 2 ? 1 : -1) * r.range(2, 4), tops[k], bw, (tops[k + 1] ?? depth + 36) - tops[k], 6);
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
// its foot on y = 44; the top (where a pigeon perches) is 26 px up. One
// 3 px outline round the whole pin, one line where the cap meets the neck.
function paintPushpin(ctx) {
  const parts = [shape.rect(14, 26, 12, 14), shape.round(6, 35, 28, 9, 4.5), shape.round(8, 18, 24, 11, 5.5)];
  for (const p of parts) inkBehind(ctx, p, LINE.small);
  cel(ctx, parts[0], { fill: C.silver, shade: C.ash, depth: 4 });
  cel(ctx, parts[1], { fill: C.paper, shade: C.silver, depth: 3 });
  cel(ctx, parts[2], { fill: C.paper, shade: C.silver, depth: 3.5 });
  line(ctx, [[14, 29], [26, 29]]);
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

// Two fat books: the top one paper (you land on it), a little thinner than
// the silver one under it and overhanging it on the right, so a pile of
// blocks is a pile of books. A breakable block is the same two books come
// apart: askew, the dark gap showing, and a bold crack from top to bottom,
// as on every breakable block in the game.
function paintBooks(ctx, w, h, breakable) {
  ctx.translate(8, 4);
  const hb = Math.round(h / 2);
  if (!breakable) {
    const top = Math.round(h * 0.46);
    const low = shape.round(-4, top - 2, w - 2, h - top + 2, 6);
    const high = shape.round(0, 0, w, top, 6);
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
  const spr = cached(`st:books:${b.w}:${b.h}:${b.breakable}`, b.w + 16, b.h + 8, (c) => paintBooks(c, b.w, b.h, b.breakable));
  ctx.drawImage(spr.canvas, b.x - 8, b.y - 4, spr.w, spr.h);
}

// ---------------------------------------------------------------- crumbling ledge: a cracked pad of paper

// A thin pad of drawing paper, cracked right through and patched with one
// strip of tape: it gives way if you linger. Like every board it has a flat
// dark band under it, so it reads as ground at a squint. Once stood on, the
// crack gapes. Painted in a (w + 24) x 44 box, the pad's top left at (12, 10).
function paintPad(k, w, gaping) {
  k.translate(12, 10);
  k.fillStyle = C.charcoal;
  k.fillRect(7, 14, w - 14, 16);
  const pad = shape.round(0, 0, w, 22, 5);
  slab(k, pad, 0, 0, w, 8, 4);
  // The tape lies flat across the crack, on the pad's face; the crack has
  // split it again.
  inside(k, pad, () => {
    k.translate(w / 2 + 2, 15.5);
    k.rotate(-0.3);
    shapeCel(k, shape.rect(-16, -5, 32, 10), { fill: tone(3.75), line: LINE.small });
  });
  const crack = P(`M${w / 2 - 8} -1h9l-4 9h10l-8 15h-8l5 -10h-9Z`);
  flat(k, crack, C.ink);
  if (gaping) ink(k, crack, LINE.small);
  ink(k, pad);
}

// Drawn around (0, 0), the middle of its top.
function crumble(ctx, c) {
  const gaping = c.t >= 0;
  const spr = cached(`st:pad:${c.w}:${gaping}`, c.w + 24, 44, (k) => paintPad(k, c.w, gaping));
  ctx.drawImage(spr.canvas, -c.w / 2 - 12, -10, spr.w, spr.h);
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
  const link = [[cx, k.y - 26], [rx, k.y - 14]];
  cord(ctx, [[k.x, -20], [cx, k.y - 90]]);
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
  // Its dark belly: the same shape, a little narrower and lower, as the flat
  // band under every board.
  ctx.save();
  ctx.translate(w * 0.04, 8);
  ctx.scale(0.92, 1);
  flat(ctx, body, C.charcoal);
  ctx.restore();
  slab(ctx, body, 0, 0, w, 8);
  ink(ctx, body);
  // The thumb hole, and three dabs of paint; the ink one runs.
  flat(ctx, shape.oval(w * 0.19, 16, 9, 4.2), C.ink);
  line(ctx, [[w * 0.44, 16], [w * 0.44, 32]], 6.5);
  [C.ink, C.slate, C.paper].forEach((fill, i) => shapeCel(ctx, shape.oval(w * (0.44 + i * 0.17), 15.5, 6), { fill, line: LINE.detail }));
}

function lift(ctx, l) {
  for (const cx of [l.x + 20, l.x + l.w - 20]) cord(ctx, [[cx, -20], [cx, l.y + 4]]);
  const spr = cached(`st:palette:${l.w}`, l.w + 12, 48, (c) => paintPalette(c, l.w));
  ctx.drawImage(spr.canvas, l.x - 6, l.y - 6, spr.w, spr.h);
}

// ---------------------------------------------------------------- beat platform: a stroke of wet ink

// The stroke's parts, w wide with the top edge on y = 0: a body with a round
// start on the left and a dry ragged end on the right, a long drip that
// thins as it runs (its drop falls on the beat, see beat()) and a short bead.
const DRIP = 0.18; // where the long drip hangs, as a share of w; its tip is 36 px down
const strokes = new Map();
function strokeParts(w) {
  if (!strokes.has(w)) {
    const body = P(`M9 0H${w - 30}Q${w - 8} 0 ${w - 2} 5L${w - 15} 9L${w - 3} 13L${w - 19} 17L${w - 9} 22H12Q0 22 0 11Q0 0 9 0Z`);
    const x = w * DRIP;
    const run = P(`M${x - 8} 16Q${x - 4} 20 ${x - 4} 25L${x - 2.5} 33A2.5 2.5 0 0 0 ${x + 2.5} 33L${x + 4} 25Q${x + 4} 20 ${x + 8} 16Z`);
    strokes.set(w, [body, run, drip(w * 0.7, 16, 7, 4)]);
  }
  return strokes.get(w);
}

// The stroke, painted in a (w + 16) x 60 box at (8, 8). Wet: solid ink with
// a paper rim and a shine along its top. Flash: the body alone in paper
// with an ink outline, for the blink before it goes.
function paintStroke(ctx, w, flash) {
  const parts = flash ? strokeParts(w).slice(0, 1) : strokeParts(w);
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
  if (flash || b.vis < 0.98) return;
  // A drop swells at the tip of the long drip, lets go on the beat and
  // falls away.
  const p = g.beatPhase ?? 0;
  const fall = p < 0.35 ? p / 0.35 : 0;
  const r = p < 0.35 ? 4.2 * (1 - fall * 0.5) : 4.2 * ((p - 0.35) / 0.65) ** 0.7;
  if (r < 1) return;
  const dx = x + w * DRIP;
  const dy = y + 33 + r * 0.7 + fall * (5 + fall * 26);
  dot(ctx, dx, dy, r + 3, C.paper);
  ctx.save();
  ctx.translate(x, y);
  flat(ctx, strokeParts(w)[1], C.ink); // the drip over the drop's rim
  ctx.restore();
  dot(ctx, dx, dy, r);
}

// ---------------------------------------------------------------- spring: an eraser on a coil

// An eraser with slanted ends: a paper top, a silver face shaded on the
// lower right and a dark sleeve round its middle. Painted in an 82 x 22
// box, its top left at (6, 4).
function paintEraser(ctx) {
  ctx.translate(6, 4);
  const body = P("M8 0H66Q71 0 69 4L66 9Q64.5 12 61 12H4Q-1 12 0.5 8L4 2Q5.5 0 8 0Z");
  cel(ctx, body, { fill: C.silver, shade: C.ash, depth: 3 });
  bands(ctx, body, C.paper, [0, 0, 72, 5]);
  bands(ctx, body, C.slate, [28, 0, 15, 12]);
  line(ctx, [[2, 5], [69, 5]]);
  ink(ctx, body);
}

// The springboard: the eraser rides on a short bold coil over a dark foot
// plate. Its top is the spring's top; it presses down 12 px when it fires
// and squashes a little on the beat.
function spring(ctx, s, g) {
  const top = s.y + s.squish * 12 + (g?.beat ?? 0) * 2;
  const base = s.base;
  shapeCel(ctx, shape.round(s.x + 8, base - 5, s.w - 16, 7, 3), { fill: C.charcoal, line: LINE.small });
  const low = base - 6;
  const high = top + 11;
  if (low - high > 1) {
    const pts = [];
    for (let i = 0; i <= 3; i++) pts.push([s.x + s.w / 2 + (i % 2 ? 13 : -13), low - ((low - high) * i) / 3]);
    line(ctx, pts, LINE.small + 4, C.paper);
    line(ctx, pts, LINE.small);
  }
  ctx.drawImage(cached("st:eraser", 82, 22, paintEraser).canvas, s.x - 3 - 6, top - 4, 82, 22);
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
  for (const cx of [s.x + 16, s.x + s.w - 16]) cord(ctx, [[cx, -20], [cx, s.y - 17]]);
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

// A heap of crumpled drawings beside a rolled one, in the quiet finish: soft
// lumps with one fold each, low and pale, so it is never mistaken for a
// block or a rock in the hero's path. About 60 px tall.
const scrap = [false, true].map((flip) =>
  still(`st:scrap:${flip}`, 150, 130, 75, 124, (ctx) => {
    if (flip) {
      ctx.translate(150, 0);
      ctx.scale(-1, 1);
    }
    // The roll, lying behind: a tube with its curl showing at the end.
    quiet(ctx, shape.round(10, 103, 116, 21, 10.5), QUIET.wood, QUIET.woodShade, 5);
    quiet(ctx, shape.oval(126, 113.5, 6, 9.5), QUIET.trim);
    line(ctx, [[126, 110], [128.5, 114], [125, 117]], LINE.thin, QUIET.trimShade);
    // Three balls of paper, back to front: [x, y, radius, fill].
    const r = rng(71);
    for (const [x, y, rad, fill] of [[42, 103, 21, QUIET.trim], [96, 106, 18, tone(4.3)], [66, 84, 20, tone(4.3)]]) {
      const pts = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + r.range(-0.15, 0.15);
        const k = rad * r.range(0.9, 1.08);
        pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k * 0.94]);
      }
      const ball = shape.smooth(pts);
      cel(ctx, ball, { fill, shade: QUIET.trimShade, depth: rad * 0.28 });
      // One fold, running in from the rim and bending down.
      line(ctx, [[x - rad * 0.8, y - rad * 0.32], [x - rad * 0.22, y - rad * 0.08], [x + rad * 0.02, y + rad * 0.38]], LINE.detail, QUIET.trimShade);
      ink(ctx, ball, QUIET.line, QUIET.ink);
    }
  }),
);

// The way out: the screening-room door with a film reel over it, and the
// big camera on its stand beside it.
const decoScreening = still("st:screening", 320, 300, 10, 296, (ctx) => {
  ctx.translate(10, 296);
  const metal = { fill: C.silver, shade: C.ash, depth: 5 };
  const card = { fill: C.paper, shade: C.silver, depth: 5 };
  // The camera stand: a column on a low tripod foot, and on top the camera
  // looking down: two film reels, a silver body and a small dark lens hood.
  const stand = [shape.rect(51, -200, 12, 189), limb(57, -11, 26, 0, 8, 7), limb(57, -11, 88, 0, 8, 7), shape.oval(57, -11, 13, 8)];
  for (const p of stand) inkBehind(ctx, p);
  for (const p of stand) cel(ctx, p, metal);
  for (const [x, y, rad] of [[40, -250, 21], [80, -245, 16]]) {
    const reel = shape.oval(x, y, rad);
    cel(ctx, reel, metal);
    for (let a = -1.57; a < 4.7; a += TAU / 5) dot(ctx, x + Math.cos(a) * rad * 0.55, y + Math.sin(a) * rad * 0.55, rad * 0.21);
    dot(ctx, x, y, rad * 0.13);
    ink(ctx, reel);
  }
  shapeCel(ctx, shape.round(22, -232, 70, 56, 9), metal);
  shapeCel(ctx, P("M47 -176H67L73 -162H41Z"), { fill: C.charcoal, line: LINE.small });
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
// hero runs on are at y = -80. The huge roller leads, wading in the ink: its
// front point is 8 px below the ledge line and 30 px short of x = 0, and all
// that reaches further is the low wave of ink it pushes along, so it never
// covers the hero's footing. The Captain rides in a cab on the roller's
// frame; the boiler, stack and rear wheel follow.
const DRUM = { x: -126, y: -72, r: 90, band: 36 };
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
    // The rear wheel, and the roller: a fat band of wet ink round a plain
    // end cap, with a paper keyline so a black head or hand in front of it
    // never merges with it, and a wet shine that stays put while it turns.
    wheel(ctx, REAR, this.wheel);
    inkBehind(ctx, shape.oval(DRUM.x, DRUM.y, DRUM.r + LINE.big / 2), 3, C.paper);
    wheel(ctx, DRUM, this.wheel * 0.5);
    for (const [a0, a1] of [[1.1, 1.34], [1.4, 1.44]]) {
      ctx.beginPath();
      ctx.arc(DRUM.x, DRUM.y, DRUM.r - 8, Math.PI * a0, Math.PI * a1);
      ctx.strokeStyle = C.paper;
      ctx.lineWidth = 5;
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

// A wheel or roller seen end-on: a fat ink band round a plain silver cap
// shaded on the lower right, two short paper ticks on the band that turn
// with it, and a paper hub.
function wheel(ctx, { x, y, r, band }, turn) {
  dot(ctx, x, y, r + LINE.big / 2);
  const ri = r - band;
  cel(ctx, shape.oval(x, y, ri), { fill: C.silver, shade: C.ash, depth: ri * 0.16 });
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = Math.max(3, band * 0.17);
  ctx.lineCap = "round";
  for (const a of [turn, turn + Math.PI]) {
    ctx.beginPath();
    ctx.arc(x, y, r - band * 0.5, a, a + 0.3);
    ctx.stroke();
  }
  shapeCel(ctx, shape.oval(x, y, Math.min(19, ri * 0.32)), { fill: C.paper, line: LINE.big });
  dot(ctx, x, y, Math.min(6.5, ri * 0.11));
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
  skins: { ledge, block, crumble, hook, lift, ghost, beat, spring, shelf, bar },
  decos: { easel: decoEasel, inkwell: decoInkwell, jar: decoJar, lamp: decoLamp, stack: (ctx, d) => scrap[d.flip ? 1 : 0](ctx, d), shed: decoScreening, pigeon: decoPigeon },
};
