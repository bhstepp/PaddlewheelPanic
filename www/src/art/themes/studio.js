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
import { TAU, LINE, rng, makeLayer, layerRes, cached, shape, cel, shapeCel, ink, inkBehind, rimShade, tone, alpha } from "../ink.js";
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
const SHINE = C.silver; // the wet shine on the brushes' black bristles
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

// ---------------------------------------------------------------- crumbling ledge: a pad of paper snapped in two

// A thin pad of drawing paper that has already snapped in the middle: two
// halves sagging toward the break (as the Manor's rotten boards do), a
// charcoal gap between their bold zigzag ends, and a big paper X of tape
// holding them together. It gives way if you linger. Like every board it
// has a flat dark band under it, so it reads as ground at a squint; the
// break and the X make it read as a different ground at run speed. Once
// stood on, the gap opens, the halves sag further and the tape tears.
// Painted in a (w + 24) x 48 box, the pad's top left at (12, 10).
const PAD = { h: 22, tread: 8, gap: 3, sag: 2, gape: 7, gapeSag: 3.6 };
// The break, top to bottom: [x offset from the middle, y].
const BREAK = [[1, -1], [-3.5, 5], [3.5, 11], [-3, 16.5], [1.5, 23]];

function paintPad(k, w, gaping) {
  k.translate(12, 10);
  const { h, tread } = PAD;
  const gap = gaping ? PAD.gape : PAD.gap; // charcoal showing between the inked ends
  const sag = gaping ? PAD.gapeSag : PAD.sag; // how far each inner end has dropped
  const off = gap / 2 + LINE.prop / 2; // from the middle to each half's end
  const mid = w / 2;
  // The flat dark band under the pad, and the charcoal in the break.
  k.fillStyle = C.charcoal;
  k.fillRect(7, 14, w - 14, 16);
  k.fill(shape.poly([...BREAK.map(([dx, y]) => [mid + dx - off - 1, y + sag]), ...BREAK.map(([dx, y]) => [mid + dx + off + 1, y + sag]).reverse()]));
  // Each half: round outer corners, the zigzag break for its inner end. It
  // pivots on its outer top corner, so its inner end sags.
  const halves = [];
  for (const side of [-1, 1]) {
    const outer = side < 0 ? 0 : w;
    const edge = BREAK.map(([dx, y]) => [mid + dx + side * off, Math.min(h, Math.max(0, y))]);
    const body = new Path2D();
    body.moveTo(...edge[0]);
    body.arcTo(outer, 0, outer, h, 5);
    body.arcTo(outer, h, edge[edge.length - 1][0], h, 5);
    for (let i = edge.length - 1; i >= 0; i--) body.lineTo(...edge[i]);
    body.closePath();
    halves.push([side, outer, side * -Math.atan2(sag, mid - off), body]);
  }
  for (const [, outer, a, body] of halves) {
    k.save();
    k.translate(outer, 0);
    k.rotate(a);
    k.translate(-outer, 0);
    cel(k, body, { fill: C.silver, shade: C.ash, depth: 4 });
    bands(k, body, C.paper, [-4, -4, w + 8, tread + 4]);
    inside(k, body, () => line(k, [[-4, tread], [w + 4, tread]]));
    ink(k, body);
    k.restore();
  }
  // The tape: two strips crossed over the break. Whole, it bridges the
  // gap; torn, each half keeps its own piece.
  const tape = (clip) => {
    for (const turn of [-0.52, 0.52]) {
      k.save();
      if (clip) {
        const [, outer, a, body] = clip;
        k.translate(outer, 0);
        k.rotate(a);
        k.translate(-outer, 0);
        k.clip(body);
        k.translate(outer, 0);
        k.rotate(-a);
        k.translate(-outer, 0);
      }
      k.translate(mid, h / 2 + sag * 0.6);
      k.rotate(turn);
      shapeCel(k, shape.round(-17, -4.5, 34, 9, 2), { fill: C.paper, shade: C.silver, depth: 2.5, line: LINE.small });
      k.restore();
    }
  };
  if (gaping) for (const half of halves) tape(half);
  else tape(null);
}

// Drawn around (0, 0), the middle of its top.
function crumble(ctx, c) {
  const gaping = c.t >= 0;
  const spr = cached(`st:pad:${c.w}:${gaping}`, c.w + 24, 48, (k) => paintPad(k, c.w, gaping));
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
  // The thumb hole, and three dabs of paint. The ink one has run a little:
  // it sags into one rounded bulge over the edge, 8 px below the dab and
  // no stem, so it never reads as an upside-down "!".
  flat(ctx, shape.oval(w * 0.19, 16, 9, 4.2), C.ink);
  const cx = w * 0.44;
  const run = P(`M${cx - 6} 15.5A6 6 0 0 1 ${cx + 6} 15.5C${cx + 6} 20 ${cx + 6.5} 23 ${cx + 4.5} 26.5A4.8 4.8 0 0 1 ${cx - 4} 27C${cx - 6} 23 ${cx - 6} 20 ${cx - 6} 15.5Z`);
  shapeCel(ctx, run, { fill: C.ink, line: LINE.detail });
  [C.slate, C.paper].forEach((fill, i) => shapeCel(ctx, shape.oval(w * (0.61 + i * 0.17), 15.5, 6), { fill, line: LINE.detail }));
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

// A teardrop hanging from (x, top): its point at the top, a round belly of
// radius r whose middle is at (cx, cy), so it can lean to one side.
const tear = (x, top, cx, cy, r) => P(`M${x} ${top}C${x + r * 0.35} ${top + (cy - top) * 0.45} ${cx + r} ${cy - r * 0.75} ${cx + r} ${cy}A${r} ${r} 0 0 1 ${cx - r} ${cy}C${cx - r} ${cy - r * 0.75} ${x - r * 0.35} ${top + (cy - top) * 0.45} ${x} ${top}Z`);

// Where the cracks open as the stroke trembles before it goes, as shares of
// its width: [where, lean], each a zigzag from the top edge down.
const CRACKS = [[0.34, 1], [0.58, -1], [0.8, 1]];

// The trembling stroke (k 0..1, growing through the half beat before it
// goes) dries and cracks: three zigzag cracks open down from its top edge,
// one after another, each from nothing to most of the stroke's depth, in
// paper on the wet ink or in ink on the paper blink.
function cracks(ctx, w, k, color) {
  ctx.save();
  ctx.clip(strokeParts(w)[0]);
  for (const [i, [u, lean]] of CRACKS.entries()) {
    const grow = Math.min(1, Math.max(0, (k - i * 0.22) / 0.34));
    if (grow <= 0) continue;
    const x = w * u;
    const pts = [[x, -2], [x + lean * 4, 5], [x - lean * 2, 10], [x + lean * 3, 15], [x, 20]];
    const n = 1 + Math.ceil(grow * (pts.length - 1));
    const last = pts[n - 1];
    const prev = pts[n - 2];
    const f = grow * (pts.length - 1) - (n - 2);
    const tip = [prev[0] + (last[0] - prev[0]) * f, prev[1] + (last[1] - prev[1]) * f];
    line(ctx, [...pts.slice(0, n - 1), tip], LINE.detail + grow * 0.6, color);
  }
  ctx.restore();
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
  // It blinks twice in the half beat before it goes, starting at once, and
  // trembles all through that half beat (b.tremble, 0..1; until the engine
  // gives it, the warning's own ramp): it shivers, cracks open across it,
  // and its rim flickers between paper and ink.
  const flash = b.warn > 0 && Math.floor(b.warn * 4) % 2 === 0;
  const tremble = Math.min(1, Math.max(0, b.tremble ?? b.warn ?? 0));
  const spr = cached(`st:stroke:${w}:${flash}`, w + 16, 60, (c) => paintStroke(c, w, flash));
  // Brushed on from the left, and wiped away the same way.
  const shown = spr.w * b.vis;
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.solid ? x - 8 : x - 8 + spr.w - shown, y - 8, shown, spr.h);
  ctx.clip();
  const t = g.time ?? 0;
  const shiver = tremble > 0 ? Math.sin(t * 83) * 1.6 * tremble : 0;
  ctx.drawImage(spr.canvas, x - 8, y - 8 + shiver, spr.w, spr.h);
  if (tremble > 0) {
    ctx.save();
    ctx.translate(x, y + shiver);
    cracks(ctx, w, tremble, flash ? C.ink : C.paper);
    // The rim flickers, more of the time as it goes.
    if (Math.sin(t * 60) > 1 - 1.4 * tremble) ink(ctx, strokeParts(w)[0], 2 + tremble, flash ? C.paper : C.ink);
    ctx.restore();
  }
  ctx.restore();
  if (flash || tremble > 0 || b.vis < 0.98) return;
  // A drop swells at the tip of the long drip into a teardrop wider than
  // the drip, still hanging from it and leaning off to the right as it
  // grows, lets go on the beat and falls away 6 px to that side, so drip and
  // drop never stand one over the other like a "!".
  const p = g.beatPhase ?? 0;
  const DROP = 5.2; // the teardrop's radius, full grown: 10 px across, the drip's tip is 5
  const LEAN = 2.5; // how far the full-grown drop's belly hangs right of the tip
  const dx = x + w * DRIP;
  const tip = y + 33; // the middle of the drip's round end
  let drop;
  if (p >= 0.35) {
    const r = DROP * ((p - 0.35) / 0.65) ** 0.7;
    if (r < 1.5) return;
    drop = tear(dx, tip - 3, dx + (LEAN * r) / DROP, tip + 1 + r * 0.9, r);
  } else {
    const fall = p / 0.35;
    const r = DROP * (1 - fall * 0.35);
    const cy = tip + 1 + DROP * 0.9 + fall * (5 + fall * 26);
    const cx = dx + LEAN + (6 - LEAN) * Math.min(1, fall * 3);
    drop = tear(cx - LEAN * (1 - Math.min(1, fall * 3)), cy - r * (1.9 - fall * 0.7), cx, cy, r);
  }
  inkBehind(ctx, drop, 3, C.paper);
  ctx.save();
  ctx.translate(x, y);
  flat(ctx, strokeParts(w)[1], C.ink); // the drip, over the drop's rim
  ctx.restore();
  flat(ctx, drop, C.ink);
}

// ---------------------------------------------------------------- spring: an eraser on a fat coil

// The springboard, in the language every zone's springboard speaks: a pad
// (here a fat eraser with slanted ends: a paper top over a silver face, a
// slate sleeve round its middle, one 4 px outline) on a fat ink coil of
// two and a half turns, each with a paper glint on its upper left, going
// down into a dark socket let into the board's tread. The coil's back half
// is a thin ash line, so the gaps between the turns stay open. At rest the
// coil stands 13 px clear between pad and board; the pad gives a little on
// every beat, is pressed down 12 px as it fires, and two arcs fly out from
// each end.
const SPRING = {
  pad: 11, // the eraser's height
  over: 6, // how far it runs past the footprint at each end
  turns: 2.5,
  rx: 17, // the coil's half width
  ry: 3.5, // how far a turn is seen from above
  wire: 6,
  socket: [24, 5.5], // the collar's half width and half height
  hole: [18, 3.5],
  sink: 6, // the collar's middle below the board's top: it lies in the tread
};

// An eraser with slanted ends, (w + 12) wide, its top left at (0, 0).
function paintEraser(ctx, w) {
  const e = w + SPRING.over * 2;
  const h = SPRING.pad;
  const body = P(`M7 0H${e - 6}Q${e} 0 ${e - 1.5} 4L${e - 4} ${h - 3}Q${e - 5.5} ${h} ${e - 9} ${h}H5Q0 ${h} 1.2 ${h - 4}L4 2Q5 0 7 0Z`);
  cel(ctx, body, { fill: C.silver, shade: C.ash, depth: 3 });
  bands(ctx, body, C.paper, [0, 0, e, 4.5]);
  bands(ctx, body, C.slate, [e * 0.39, 0, e * 0.2, h]);
  line(ctx, [[2, 4.5], [e - 1, 4.5]]);
  ink(ctx, body);
}

// The coil from just under the pad (y0) down into the socket (y1): a helix
// seen from a little above, its near half a fat ink wire with a paper glint
// on the upper left of each turn, its far half a thin ash line.
function springCoil(ctx, cx, y0, y1) {
  const { turns, rx, ry, wire } = SPRING;
  const pitch = Math.max(0, y1 - y0 - ry * 2) / turns;
  const steps = turns * 24;
  const at = (i) => {
    const a = (i / 24) * TAU - Math.PI / 2;
    return [cx - Math.cos(a) * rx, y0 + ry + (i / 24) * pitch + Math.sin(a) * ry, Math.sin(a) > 0];
  };
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";
  for (const near of [false, true]) {
    ctx.strokeStyle = near ? C.ink : C.ash;
    ctx.lineWidth = near ? wire : LINE.small;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= steps; i++) {
      const [px, py, front] = at(i);
      if (front === near) {
        if (!pen) ctx.moveTo(...at(Math.max(0, i - 1)));
        ctx.lineTo(px, py);
        pen = true;
      } else {
        if (pen) ctx.lineTo(px, py);
        pen = false;
      }
    }
    ctx.stroke();
  }
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = LINE.detail;
  ctx.beginPath();
  for (let k = 0; k * 24 + 11 <= steps; k++) {
    for (let i = 6; i <= 11; i++) {
      const [px, py] = at(k * 24 + i);
      if (i === 6) ctx.moveTo(px - 0.4, py - wire * 0.2);
      else ctx.lineTo(px - 0.4, py - wire * 0.2);
    }
  }
  ctx.stroke();
  ctx.restore();
}

// The socket and coil are painted per frame (the coil's height changes);
// the eraser and the collar are sprites.
function spring(ctx, s, g) {
  const { x } = s;
  const w = s.w ?? 64;
  const base = s.base ?? s.y + (s.h ?? 24);
  const k = s.squish ?? 0; // 1 as it fires, back to 0 a fifth of a second later
  const top = s.y + k * 12 + (g?.beat ?? 0) * 2;
  const cx = x + w / 2;
  const [cw, ch] = SPRING.socket;
  const [hw, hh] = SPRING.hole;
  const sy = base + SPRING.sink;
  // The socket's collar and the dark hole the coil goes down into.
  shapeCel(ctx, shape.oval(cx, sy, cw, ch), { fill: C.charcoal, line: LINE.small });
  ctx.fillStyle = C.ink;
  ctx.fill(shape.oval(cx, sy - 0.5, hw, hh));
  springCoil(ctx, cx, top + SPRING.pad - 3, sy + 2);
  // The collar's near lip, in front of the coil where it goes down.
  const lip = new Path2D();
  lip.ellipse(cx, sy, cw, ch, 0, 0, Math.PI);
  lip.ellipse(cx, sy - 0.5, hw, hh, 0, Math.PI, 0, true);
  lip.closePath();
  ctx.fillStyle = C.charcoal;
  ctx.fill(lip);
  const rim = new Path2D();
  rim.ellipse(cx, sy, cw, ch, 0, 0.05, Math.PI - 0.05);
  ink(ctx, rim, LINE.small);
  const pad = cached(`st:eraser:${w}`, w + SPRING.over * 2 + 8, SPRING.pad + 8, (c) => {
    c.translate(4, 4);
    paintEraser(c, w);
  });
  ctx.drawImage(pad.canvas, x - SPRING.over - 4, top - 4, pad.w, pad.h);
  if (k > 0) {
    // Boing: two short arcs at each end, flying out as the pad comes down.
    const out = (1 - k) * 8;
    const cy = top + SPRING.pad / 2;
    ctx.save();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.small;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      const ex = side < 0 ? x - SPRING.over : x + w + SPRING.over;
      const a = side < 0 ? Math.PI : 0;
      for (const r of [9, 17]) {
        ctx.beginPath();
        ctx.arc(ex - side * 6, cy, r + out, a - 0.55, a + 0.55);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- switch: a lever in a paint tin

// The boss level's lever, the one thing that holds the Captain off: an ink
// rod with a paper knob (a pencil's eraser end) standing in a tin of paint.
// The tin is silver with its shadow side charcoal, a lip of slate paint
// round its rim that has run once down the front, and one 4 px outline; no
// paper on top: a lever is not a place to land. No words either: while a
// whistle would pull it right now (s.lit), the knob swells on the beat in a
// paper glow and two rings of sound pulse round it, as on the River's and
// the Manor's levers. The default lever's box (44 x 34) and arm (40 px from
// a pivot 30 px up).
const LEVER = { w: 44, h: 34, pivot: 30, len: 40, knob: 9, arm: 6 };

// Painted with the middle of the tin's foot at the origin.
function paintTin(ctx) {
  const { w, h } = LEVER;
  const can = shape.round(-w / 2 + 2, -h + 4, w - 4, h - 4, 4);
  const rim = shape.round(-w / 2, -h, w, 8, 4);
  inkBehind(ctx, can);
  inkBehind(ctx, rim);
  ctx.fillStyle = C.silver;
  ctx.fill(can);
  rimShade(ctx, can, C.charcoal, 9, 1); // the shadow side, down the right
  line(ctx, [[-w / 2 + 4, -7], [w / 2 - 4, -7]], LINE.detail); // the seam round its foot
  // The paint: the rim's lip, and one fat run down the front, short and
  // round-ended, well left of the middle.
  const run = P(`M-14 ${-h + 6}H-4V${-h + 13}A5 5 0 0 1 -14 ${-h + 13}Z`);
  ctx.fillStyle = C.slate;
  ctx.fill(rim);
  ctx.fill(run);
  ink(ctx, run, LINE.detail);
  ctx.fill(shape.rect(-15, -h + 4, 12, 4)); // the run's root, over its own line
  ctx.fillStyle = tone(2.6);
  ctx.fill(shape.round(-w / 2 + 4, -h + 1.5, w * 0.45, 2.5, 1.25)); // a wet gleam on the lip
}

function lever(ctx, s, g) {
  const { x, y } = s;
  const { pivot, len, knob, arm } = LEVER;
  const spr = cached("st:tin", LEVER.w + 12, LEVER.h + 12, (c) => {
    c.translate(LEVER.w / 2 + 6, LEVER.h + 6);
    paintTin(c);
  });
  ctx.drawImage(spr.canvas, x - LEVER.w / 2 - 6, y - LEVER.h - 6, spr.w, spr.h);
  const a = -0.7 + (s.flipped ?? 0) * 1.4;
  const py = y - pivot;
  const kx = x + Math.sin(a) * len;
  const ky = py - Math.cos(a) * len;
  line(ctx, [[x, py], [kx, ky]], arm);
  shapeCel(ctx, shape.oval(x, py, 5.5), { fill: C.silver, shade: C.ash, depth: 2.5, line: LINE.small });
  // Lit only while a whistle would pull it right now. Until the engine says
  // so (s.lit), it is lit while it waits within reach ahead of the hero.
  const lit = !s.used && !!(s.lit ?? (g?.hero && g.hero.x < x && x - g.hero.x < 500));
  const r = knob * (1 + (lit ? 0.16 * (g?.beat ?? 0) : 0));
  if (lit) dot(ctx, kx, ky, r + 5, C.paper);
  // The eraser's ferrule, where the rod meets the knob.
  ctx.save();
  ctx.translate(kx, ky);
  ctx.rotate(a);
  shapeCel(ctx, shape.round(-6.5, r - 3, 13, 7, 2), { fill: C.slate, line: LINE.small });
  ctx.restore();
  shapeCel(ctx, shape.oval(kx, ky, r), { fill: C.paper, shade: C.silver, depth: 3.5, line: lit ? LINE.prop : LINE.small });
  if (!lit) return;
  ctx.save();
  ctx.globalAlpha = 0.55 + 0.45 * Math.sin((g?.time ?? 0) * 6);
  ctx.lineCap = "round";
  for (const [lw, color] of [[LINE.small + 3, C.ink], [LINE.small, C.paper]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (const side of [0, Math.PI]) {
      ctx.moveTo(kx + Math.cos(side - 0.6) * (r + 11), ky + Math.sin(side - 0.6) * (r + 11));
      ctx.arc(kx, ky, r + 11, side - 0.6, side + 0.6);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- ghost: a living ink blot

// The soft flat shadow an awake blot casts on the floor under it
// (o.floorY): its size and darkness say how high it floats, so the player
// can tell at a glance whether to jump it, slide under it or let it be.
// Low: wide and dark. High: medium. Ceiling: small and pale. It breathes a
// little as the blot bobs. [half width, half height, ink opacity]
const BLOT_SHADOW = { low: [36, 6, 0.46], high: [25, 4.5, 0.27], ceiling: [14, 3, 0.13] };

// Until the level gives a height class, it is read from the height.
const heightClassOf = (o, floor) => {
  const up = floor - (o.y0 ?? o.cy);
  return up < 95 ? "low" : up < 190 ? "high" : "ceiling";
};

function blotShadow(ctx, o) {
  const floor = o.floorY;
  if (typeof floor !== "number") return;
  const [rx, ry, a] = BLOT_SHADOW[o.heightClass] ?? BLOT_SHADOW[heightClassOf(o, floor)];
  const bob = Math.max(-1, Math.min(1, ((o.cy ?? 0) - (o.y0 ?? o.cy ?? 0)) / 18)); // -1 up .. 1 down
  const k = 1 + bob * 0.08;
  ctx.fillStyle = alpha(C.ink, a * (1 + bob * 0.15));
  ctx.beginPath();
  ctx.ellipse(o.x, floor + 1.5, rx * k, ry * k, 0, 0, TAU);
  ctx.fill();
}

function ghost(ctx, o, g) {
  const t = g.time;
  const limp = o.stun > 0; // whistled: it sags into a harmless grey puddle
  if (!limp) blotShadow(ctx, o);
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
  // The wet shine on the bristles: one curved crescent down their lit side,
  // bowing out with the belly of the bristles, 5 px wide at the top and 3
  // at the bottom, from a quarter to three fifths of the way down the head,
  // 8 px in from its edge. No dot under it: a streak over a dot on black
  // reads as a "!".
  flat(ctx, gleam(10, head + (bottom - head) * 0.25, head + (bottom - head) * 0.6, 2), SHINE);
}

// A crescent highlight down from (x, y0) to y1, its left edge at x at both
// ends and `bow` px further left in the middle, 5 px wide tapering to 3,
// with round ends.
function gleam(x, y0, y1, bow) {
  const n = 12;
  const left = [];
  const right = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const hw = 2.5 - u;
    const cx = x + hw - bow * Math.sin(Math.PI * u);
    const y = y0 + (y1 - y0) * u;
    left.push([cx - hw, y]);
    right.push([cx + hw, y]);
  }
  const p = new Path2D();
  p.moveTo(...left[0]);
  for (const pt of left.slice(1)) p.lineTo(...pt);
  p.arc(x + 1.5, y1, 1.5, Math.PI, 0, true);
  for (const pt of right.reverse()) p.lineTo(...pt);
  p.arc(x + 2.5, y0, 2.5, 0, Math.PI, true);
  p.closePath();
  return p;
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

// A giant ink bottle with a quill in it. The glass is a mid grey with its
// shadow side a step darker; the ink shows only in the neck, and a drop on
// the label says what is inside: those two are the only slate on it, so at
// a squint it is a pale bottle, not a dark block to jump.
const WELL = { glass: tone(3.3), shade: tone(2.6) };
const decoInkwell = still("st:inkwell", 130, 200, 65, 196, (ctx) => {
  ctx.translate(65, 196);
  line(ctx, [[4, -110], [52, -190]], QUIET.line + 1, QUIET.ink);
  quiet(ctx, P("M13 -128Q16 -186 56 -194Q54 -150 13 -128Z"), QUIET.trim, QUIET.trimShade, 6);
  const bottle = P("M-42 0Q-56 -60 -28 -84L-16 -96V-110H16V-96L28 -84Q56 -60 42 0Z");
  cel(ctx, bottle, { fill: WELL.glass, shade: WELL.shade, depth: 13 });
  bands(ctx, bottle, C.slate, [-20, -112, 40, 16]); // the ink in the neck
  ink(ctx, bottle, QUIET.line, QUIET.ink);
  quiet(ctx, shape.round(-22, -122, 44, 14, 5), QUIET.wood, QUIET.woodShade, 4);
  quiet(ctx, shape.round(-26, -62, 52, 36, 6), QUIET.trim, QUIET.trimShade, 5);
  flat(ctx, drop(0, -44, 12), C.slate);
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

// The way out: the screening-room booth, its door with a round porthole and
// a film reel over it, and beside it the projector on its stand, turned
// toward the booth and throwing a pale cone of light on its wall. It is the
// biggest piece of dressing in the zone and the hero ends the level in
// front of it, so it is in the quiet finish, like the River's dockhouse: a
// 3 px charcoal line, silver walls, a wood door, a slate porthole, and on
// the cornice only a thin paper rim (a long paper top up there would read
// as a ledge to land on). Nothing dark at the height of his head.
const decoScreening = still("st:screening", 320, 300, 10, 296, (ctx) => {
  ctx.translate(10, 296);
  const q = { line: QUIET.line, outline: QUIET.ink };
  const metal = { fill: QUIET.trim, shade: QUIET.trimShade, depth: 5 };
  // The booth's wall, with the cornice's shadow across its top.
  const wall = P("M128 0L134 -232H286L292 0Z");
  flat(ctx, wall, QUIET.trim);
  bands(ctx, wall, QUIET.trimShade, [120, -232, 180, 20]);
  ink(ctx, wall, QUIET.line, QUIET.ink);
  // The door, its porthole (slate, with a glint) and its knob.
  shapeCel(ctx, shape.rect(164, -166, 92, 166), { fill: QUIET.wood, shade: QUIET.woodShade, depth: 7, ...q });
  shapeCel(ctx, shape.oval(210, -112, 21), { fill: C.slate, ...q });
  line(ctx, [[198, -120], [206, -128]], LINE.small, C.paper);
  dot(ctx, 242, -68, 4, QUIET.ink);
  // The cornice: silver, with only a thin paper rim along its top.
  const cornice = shape.round(118, -246, 184, 16, 6);
  cel(ctx, cornice, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 4 });
  bands(ctx, cornice, C.paper, [118, -246, 184, 5.5]);
  ink(ctx, cornice, QUIET.line, QUIET.ink);
  // The reel over the door.
  const sign = shape.oval(210, -262, 30);
  cel(ctx, sign, { fill: C.paper, shade: C.silver, depth: 5 });
  for (let a = -1.57; a < 4.7; a += TAU / 5) dot(ctx, 210 + Math.cos(a) * 17, -262 + Math.sin(a) * 17, 6.5, C.slate);
  dot(ctx, 210, -262, 4, QUIET.ink);
  ink(ctx, sign, QUIET.line, QUIET.ink);
  // The projector's stand: a column on a low tripod foot.
  const stand = [shape.rect(51, -180, 12, 169), limb(57, -11, 26, 0, 8, 7), limb(57, -11, 88, 0, 8, 7), shape.oval(57, -11, 13, 8)];
  for (const p of stand) inkBehind(ctx, p, QUIET.line, QUIET.ink);
  for (const p of stand) cel(ctx, p, metal);
  // The projector, facing right: two reels on top, a silver body, and a
  // short barrel of a lens pointing at the booth, its light a flat pale
  // cone that lies across the booth's wall.
  for (const [x, y, rad] of [[40, -250, 21], [80, -245, 16]]) {
    const reel = shape.oval(x, y, rad);
    cel(ctx, reel, metal);
    for (let a = -1.57; a < 4.7; a += TAU / 5) dot(ctx, x + Math.cos(a) * rad * 0.55, y + Math.sin(a) * rad * 0.55, rad * 0.21, C.slate);
    dot(ctx, x, y, rad * 0.13, QUIET.ink);
    ink(ctx, reel, QUIET.line, QUIET.ink);
  }
  ctx.fillStyle = alpha(C.paper, 0.3);
  ctx.fill(P("M106 -216L174 -229V-187L106 -206Z"));
  shapeCel(ctx, shape.round(86, -219, 20, 16, 4), { fill: C.ink, ...q });
  line(ctx, [[94, -215.5], [100, -215.5]], LINE.thin, C.slate);
  shapeCel(ctx, shape.round(22, -232, 70, 56, 9), { ...metal, ...q });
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
    // The rear wheel, and the roller (see drum()).
    wheel(ctx, REAR, this.wheel);
    drum(ctx, DRUM, this.wheel * 0.5);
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

// The roller seen end-on: a mid-grey drum, so the hero's black head and
// hands always read in front of it (a black disc this size swallowed him).
// A slate face with its lower right in charcoal shadow, one silver gleam
// on its upper left that stays put while it turns, four charcoal bolts
// that turn with it, a 5 px ink line round the silhouette only and a paper
// keyline outside that. The paper hub cap is the arm's (paintRollerBody).
const DRUM_LOOK = { face: C.slate, shade: C.charcoal, gleam: C.silver, bolt: C.charcoal };

function drum(ctx, { x, y, r }, turn) {
  inkBehind(ctx, shape.oval(x, y, r + LINE.big / 2), 3, C.paper);
  dot(ctx, x, y, r + LINE.big / 2);
  cel(ctx, shape.oval(x, y, r - LINE.big / 2), { fill: DRUM_LOOK.face, shade: DRUM_LOOK.shade, depth: r * 0.3 });
  for (let i = 0; i < 4; i++) {
    const a = turn + (i * TAU) / 4;
    dot(ctx, x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, 4.5, DRUM_LOOK.bolt);
  }
  ctx.beginPath();
  ctx.arc(x, y, r - 15, Math.PI * 1.08, Math.PI * 1.36);
  ctx.strokeStyle = DRUM_LOOK.gleam;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.stroke();
}

// A wheel seen end-on: a fat ink band round a plain silver cap shaded on
// the lower right, two short paper ticks on the band that turn with it,
// and a paper hub.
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

// Everything that does not turn, but the cab: the strut from the boiler up
// to the back of the cab, the one tapered arm from the cab's floor down to
// the drum's hub with its paper bolt cap, the stack and the boiler. Painted
// in a 420 x 260 box whose corner is at (-500, -290).
const ARM = { fill: C.silver, shade: C.ash };

function paintRollerBody(ctx) {
  ctx.translate(500, 290);
  const strut = limb(-250, -146, -186, -214, 18);
  inkBehind(ctx, strut, LINE.big);
  cel(ctx, strut, { fill: C.silver, shade: C.ash, depth: 6 });
  const arm = limb(CABIN.x, CABIN.y + 2, DRUM.x, DRUM.y, 32, 18);
  inkBehind(ctx, arm, LINE.big);
  cel(ctx, arm, { fill: ARM.fill, shade: ARM.shade, depth: 8 });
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
  skins: { ledge, block, crumble, hook, lift, ghost, beat, spring, switch: lever, shelf, bar },
  decos: { easel: decoEasel, inkwell: decoInkwell, jar: decoJar, lamp: decoLamp, stack: (ctx, d) => scrap[d.flip ? 1 : 0](ctx, d), shed: decoScreening, pigeon: decoPigeon },
};
