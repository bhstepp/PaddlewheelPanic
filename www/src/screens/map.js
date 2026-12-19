// The journey map: a clean parchment page with the river running through
// it, a round medallion for each zone and a dotted trail linking every level
// stop. Tap a stop to see its card.
//
// Layout grid: 56 px page margins; the header (totals, title) and the footer
// (buttons) sit on those margins. Medallions alternate above and below the
// river; each zone's three stops hug its medallion on the river side, and
// the river meanders between the two rows of stops.
import { PALETTE as C, SERIF } from "../art/palette.js";
import { TAU, makeLayer, LINE, shape, cel, shapeCel, ink, inkBehind, tone, alpha } from "../art/ink.js";
import { spacedText } from "../art/draw.js";
import { CONFIG } from "../config.js";
import { ZONES } from "../zones/index.js";
import { levelDef } from "../levels/index.js";
import { levelRecord, isDone, totalStars, totalReels } from "../storage.js";
import { button, inside, starRow, reelIcon, TAP_PAD, boldFrame, PAGE, FRAME, FRAME_IN } from "./common.js";

const W = CONFIG.width;
const H = CONFIG.height;

const MARGIN = 56;
const TITLE_Y = 59;
const FOOT_Y = 627;
const FOOT_H = 46;

// The upper row sits a little higher than the lower one (UP_LIFT), so the
// you-are-here cap on a middle stop clears the medallion above it all
// through its hop; the stops themselves keep to one line (see nodePos).
const UP_LIFT = 10;
export const ZONE_POS = [
  [190, 176 - UP_LIFT],
  [415, 532],
  [640, 176 - UP_LIFT],
  [865, 532],
  [1090, 176 - UP_LIFT],
];
const MED_R = 60; // medallion
// The medallion's outer edge (the outside of its 4 px ink ring) at scale 1.
export const MEDALLION_EDGE = MED_R + LINE.prop / 2;
const PIC_R = 51; // the picture inside its frame (pictures are drawn for 47)
const STOP_R = 24; // a level stop (48 px across)
const STOP_ARC = [
  [-86, 104],
  [0, 114],
  [86, 104],
];
// A stop's tap target, relative to its centre: the token and its star row,
// 82 px each way (44 CSS px at 844 x 390). Neighbouring stops are 86 px
// apart, so targets never overlap.
const STOP_HIT = { x: -41, y: -32, w: 82, h: 82 };
const LIP = 4; // the ink edge an open stop stands on
// Where a found reel's badge sits on its stop: on the rim at the lower
// right, clear of the label and of the star row.
const BADGE = [23, 17];

export function nodePos(zi, li) {
  const [zx, zy] = ZONE_POS[zi];
  const up = zy > 400; // lower-row zones put their stops above the medallion
  const [dx, dy] = STOP_ARC[li];
  return [zx + dx, up ? zy - dy - 4 : zy + dy + UP_LIFT];
}

// A level is open when it exists and the one before it has been finished.
export function isUnlocked(id) {
  if (!levelDef(id)) return false;
  const [z, l] = id.split("-").map(Number);
  if (z === 1 && l === 1) return true;
  const prev = l > 1 ? `${z}-${l - 1}` : `${z - 1}-3`;
  return isDone(prev);
}

// ---------------------------------------------------------------- the page

let bg = null;
const banners = []; // each zone's name ribbon, { x, y, w, h }, as last painted

// The river's middle line. It bends down under the upper zones and up over
// the lower ones (one bend every 225 px), so it keeps clear of both rows of
// stops, with a small wobble so the bends are not all alike.
const BEND = TAU / 450;
function riverY(x) {
  return 364 + 12 * Math.cos((x - 190) * BEND) + 2 * Math.sin(x * 0.023 + 0.9);
}

// Its half-width: fullest in the bends, narrowest where the trail fords it.
function riverHalf(x) {
  return 21.5 + 3.4 * Math.cos((x - 190) * BEND * 2) + 1.2 * Math.sin(x * 0.013 + 2);
}

// The page is painted once, at res device pixels per map pixel (the scale
// it is shown at, see drawMap), so it is as sharp as what is drawn over it.
function paintMap(res) {
  const lay = makeLayer(W, H, res);
  lay.res = res;
  const { ctx } = lay;
  // Parchment: paper in the middle, silver toward the edges. No texture.
  const g = ctx.createRadialGradient(W / 2, 370, 150, W / 2, 370, 760);
  g.addColorStop(0, C.paper);
  g.addColorStop(0.45, C.paper);
  g.addColorStop(1, C.silver);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // The river ends under the frame's outer rule.
  ctx.save();
  ctx.beginPath();
  ctx.rect(FRAME.inset, FRAME.inset, W - FRAME.inset * 2, H - FRAME.inset * 2);
  ctx.clip();
  paintRiver(ctx);
  ctx.restore();
  // Names ride on the side away from the river.
  ZONES.forEach((z, i) => {
    const [x, y] = ZONE_POS[i];
    medallion(ctx, i, x, y);
    banners[i] = banner(ctx, z.name, x, y > 400 ? y + MED_R + 2 : y - MED_R - 2);
  });
  compass(ctx, 150, 512, 40);
  helm(ctx, W - 150, 512, 40);
  boldFrame(ctx, PAGE);
  spacedText(ctx, "THE RIVER JOURNEY", W / 2, TITLE_Y, 34, 8, { color: C.ink });
  return lay;
}

// A quiet compass rose (page dressing: slate lines, no ink).
function compass(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  const back = shape.oval(0, 0, r);
  cel(ctx, back, { fill: tone(4.55), line: 0 });
  ink(ctx, back, LINE.detail, C.slate);
  ink(ctx, shape.oval(0, 0, r - 8), 2, tone(3.4));
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4 - Math.PI / 2;
    const len = i % 2 ? r * 0.62 : r * 0.92;
    const tip = [Math.cos(a) * len, Math.sin(a) * len];
    const l = [Math.cos(a - Math.PI / 2) * 7, Math.sin(a - Math.PI / 2) * 7];
    const rr = [Math.cos(a + Math.PI / 2) * 7, Math.sin(a + Math.PI / 2) * 7];
    ctx.fillStyle = C.slate;
    ctx.fill(shape.poly([[0, 0], tip, l]));
    ctx.fillStyle = C.paper;
    ctx.fill(shape.poly([[0, 0], tip, rr]));
    ink(ctx, shape.poly([l, tip, rr, [0, 0]]), 2, C.slate);
  }
  ctx.fillStyle = C.slate;
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, TAU);
  ctx.fill();
  ctx.font = `italic bold 20px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("N", 0, -r - 16);
  ctx.restore();
}

// A ship's wheel in the compass's quiet finish, balancing it on the right.
// One silhouette (rim, spokes and handles outlined from behind), then a
// single line round the hub.
function helm(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.2);
  const rim = new Path2D();
  rim.arc(0, 0, r * 0.74, 0, TAU);
  rim.moveTo(r * 0.56, 0);
  rim.arc(0, 0, r * 0.56, 0, TAU);
  const parts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const w = 2.4;
    const len = r * 1.02;
    parts.push(shape.poly([[-sn * w, c * w], [c * len - sn * w, sn * len + c * w], [c * len + sn * w, sn * len - c * w], [sn * w, -c * w]]));
    parts.push(shape.oval(c * r * 1.08, sn * r * 1.08, 6.5, 4.2, a));
  }
  const hub = shape.oval(0, 0, r * 0.22);
  for (const p of [...parts, rim, hub]) inkBehind(ctx, p, LINE.detail, C.slate);
  ctx.fillStyle = tone(4.35);
  for (const p of parts) ctx.fill(p);
  ctx.fill(rim, "evenodd");
  ctx.fillStyle = tone(3.4);
  ctx.fill(hub);
  ink(ctx, shape.oval(0, 0, r * 0.1), 2, C.slate);
  ctx.restore();
}

// One wave mark: a short arch, thick in the middle and tapering to both
// tips (the River zone's wave dash).
function wave(ctx, x, y, len, lw) {
  const rise = len * 0.09;
  ctx.beginPath();
  ctx.moveTo(x - len / 2, y);
  ctx.quadraticCurveTo(x, y - rise * 2 - lw * 0.6, x + len / 2, y);
  ctx.quadraticCurveTo(x, y - rise * 2 + lw * 0.6, x - len / 2, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// The river: one clean ribbon that swells in its bends and narrows at the
// fords, its lower bank a shade darker, and a few paper wave marks in the
// bends, clear of where the trail crosses.
function paintRiver(ctx) {
  const top = [];
  const mid = [];
  const bot = [];
  for (let x = -12; x <= W + 12; x += 4) {
    const y = riverY(x);
    const hw = riverHalf(x);
    const s = (riverY(x + 1) - riverY(x - 1)) / 2;
    const n = Math.hypot(1, s);
    const nx = -s / n;
    const ny = 1 / n;
    top.push([x - nx * hw, y - ny * hw]);
    mid.push([x + nx * hw * 0.42, y + ny * hw * 0.42]);
    bot.push([x + nx * hw, y + ny * hw]);
  }
  ctx.fillStyle = tone(3.85);
  ctx.fill(shape.poly([...top, ...bot.slice().reverse()]));
  ctx.fillStyle = tone(3.35);
  ctx.fill(shape.poly([...mid, ...bot.slice().reverse()]));
  ctx.save();
  ctx.fillStyle = C.paper;
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 1.2;
  ctx.lineJoin = "round";
  // [x, offset from the middle line (in half-widths), length]
  for (const [x, o, len] of [
    [62, -0.35, 20], [120, 0.22, 14],
    [166, -0.42, 22], [226, 0.14, 15],
    [392, -0.32, 21], [448, 0.2, 14],
    [616, -0.4, 22], [676, 0.16, 15],
    [842, -0.34, 21], [898, 0.18, 14],
    [1066, -0.4, 22], [1126, 0.14, 15],
    [1196, -0.32, 18],
  ]) {
    wave(ctx, x, riverY(x) + o * riverHalf(x), len, 2.8);
  }
  ctx.restore();
}

// A little sidewheeler chugging down the river from left to right: a flat
// two-tone silhouette with no outline and one puff of smoke, drawn every
// frame over the page and under the trail. Built facing right, its
// waterline at y = 0.
let boat = null;
function boatShapes() {
  if (boat) return boat;
  const hull = new Path2D();
  hull.moveTo(-23, -6);
  hull.lineTo(18, -6);
  hull.quadraticCurveTo(23, -6.5, 27, -10);
  hull.quadraticCurveTo(25, 0.5, 15, 3.5);
  hull.lineTo(-18, 3.5);
  hull.quadraticCurveTo(-23, 3, -23, -6);
  hull.closePath();
  const house = [shape.round(-18, -14, 28, 9, 2.5), shape.round(-3, -20.5, 9, 8, 2)];
  const stack = shape.poly([[-13, -13], [-13, -28], [-15.5, -31.5], [-6.5, -31.5], [-9, -28], [-9, -13]]);
  const box = new Path2D();
  box.arc(3, -5, 9, Math.PI, TAU);
  box.closePath();
  return (boat = { hull, house, stack, box });
}

function steamer(ctx, t) {
  const { hull, house, stack, box } = boatShapes();
  const span = W + 160;
  const x = ((t * 21 + 480) % span) - 80;
  const y = riverY(x) + 4 + Math.sin(t * 2.4) * 0.8;
  const slope = Math.atan2(riverY(x + 12) - riverY(x - 12), 24);
  ctx.save();
  ctx.beginPath();
  const inside = Math.ceil(FRAME_IN);
  ctx.rect(inside, inside, W - inside * 2, H - inside * 2);
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(slope + Math.sin(t * 2.4 + 1.2) * 0.025);
  ctx.scale(0.9, 0.9);
  // Its wake: two paper wave marks trailing off the stern.
  ctx.fillStyle = C.paper;
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 1.2;
  ctx.lineJoin = "round";
  const w = Math.sin(t * 5) * 1.5;
  wave(ctx, -31 + w, 2.5, 11, 3.4);
  wave(ctx, -44 - w, 3.5, 7, 2.8);
  // One puff at a time: out of the stack, drifting back and up, then gone.
  const p = (t / 1.6) % 1;
  const pr = (2.5 + 4 * p) * Math.min(1, (1 - p) / 0.3);
  ctx.fillStyle = tone(3.3);
  ctx.beginPath();
  ctx.arc(-12 - 11 * p, -33 - 5 * p, pr, 0, TAU);
  ctx.fill();
  ctx.fillStyle = C.charcoal;
  ctx.fill(stack);
  ctx.fillStyle = C.slate;
  for (const part of house) ctx.fill(part);
  ctx.fillStyle = C.charcoal;
  ctx.fill(hull);
  ctx.fillStyle = C.ash;
  ctx.fill(box);
  ctx.restore();
}

// A zone name on a swallow-tailed ribbon across the foot of its medallion.
// Returns the ribbon's box.
function banner(ctx, name, x, y) {
  ctx.font = `italic bold 20px ${SERIF}`;
  const hw = ctx.measureText(name).width / 2 + 26;
  const hh = 14;
  const n = 9;
  const p = shape.poly([
    [x - hw, y - hh],
    [x + hw, y - hh],
    [x + hw - n, y],
    [x + hw, y + hh],
    [x - hw, y + hh],
    [x - hw + n, y],
  ]);
  shapeCel(ctx, p, { fill: C.paper, line: LINE.small });
  ctx.fillStyle = C.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, x, y + 1);
  return { x: x - hw, y: y - hh, w: hw * 2, h: hh * 2 };
}

// ---------------------------------------------------------------- medallions
//
// Each picture is drawn around (0, 0) inside a circle of radius PIC_R (51),
// clipped by the frame: two or three bold, cel-shaded shapes that say what
// the zone is. Outlines are LINE.small (3 px), details LINE.detail.

const S = LINE.small;
const D = LINE.detail;

function seg(ctx, x0, y0, x1, y1, w = D, color = C.ink) {
  const p = new Path2D();
  p.moveTo(x0, y0);
  p.lineTo(x1, y1);
  ink(ctx, p, w, color);
}

// The River: a sidewheeler's tall stack and its paddle box on the water.
function picRiver(ctx) {
  ctx.fillStyle = tone(4.62);
  ctx.fillRect(-50, -50, 100, 100);
  shapeCel(ctx, shape.lobes([[-10, -31, 7], [2, -35, 8.5], [15, -31, 6.5]]), { fill: C.paper, shade: tone(3.95), line: S });
  const stack = shape.poly([[-28, 14], [-28, -20], [-32, -29], [-13, -29], [-17, -20], [-17, 14]]);
  shapeCel(ctx, stack, { fill: C.ink, line: S });
  seg(ctx, -24, -17, -24, 6, 2.4, C.slate);
  // Paddle box: a half disc with a sunburst of slats.
  const box = new Path2D();
  box.arc(12, 14, 26, Math.PI, TAU);
  box.closePath();
  box.bounds = [-14, -12, 52, 26];
  box.size = 26;
  cel(ctx, box, { fill: C.paper, shade: C.silver });
  for (const a of [-2.62, -2.09, -1.57, -1.05, -0.52]) seg(ctx, 12 + Math.cos(a) * 8, 14 + Math.sin(a) * 8, 12 + Math.cos(a) * 19, 14 + Math.sin(a) * 19);
  const rim = new Path2D();
  rim.arc(12, 14, 19, Math.PI, TAU);
  ink(ctx, rim, D);
  ink(ctx, box, S);
  const hub = new Path2D();
  hub.arc(12, 14, 7, Math.PI, TAU);
  hub.closePath();
  ctx.fillStyle = C.ink;
  ctx.fill(hub);
  // Hull and water.
  shapeCel(ctx, shape.round(-40, 12, 84, 10, 5), { fill: tone(2.3), line: S });
  ctx.fillStyle = tone(3.25);
  ctx.fillRect(-50, 21, 100, 30);
  seg(ctx, -50, 21, 50, 21, D);
  seg(ctx, -30, 30, -17, 30, 3, C.paper);
  seg(ctx, 6, 36, 22, 36, 3, C.paper);
}

// Switchback Mountains: two snow-capped peaks and a pine.
function picMountains(ctx) {
  ctx.fillStyle = tone(4.62);
  ctx.fillRect(-50, -50, 100, 100);
  shapeCel(ctx, shape.poly([[-48, 26], [-20, -14], [6, 26]]), { fill: tone(3.95), shade: tone(3.45), line: S });
  const peak = shape.poly([[-22, 30], [10, -30], [44, 30]]);
  shapeCel(ctx, peak, { fill: C.silver, shade: C.ash, line: S });
  const cap = shape.poly([[10, -30], [20.5, -10.5], [15.5, -6.5], [10.5, -11], [5.5, -5.5], [-0.5, -10.5]]);
  shapeCel(ctx, cap, { fill: C.paper, line: D });
  // Ground.
  const ground = shape.smooth([[-56, 27], [-20, 23], [20, 29], [56, 24], [56, 56], [-56, 56]]);
  cel(ctx, ground, { fill: tone(3.8) });
  const edge = new Path2D();
  edge.moveTo(-56, 27);
  edge.quadraticCurveTo(-20, 23, 0, 26);
  edge.quadraticCurveTo(20, 29, 38, 26.5);
  edge.quadraticCurveTo(56, 24, 60, 24);
  ink(ctx, edge, D);
  // Pine.
  const pine = shape.poly([
    [-26, -10], [-34, 3], [-30, 3], [-37, 15], [-31, 15], [-39, 28],
    [-13, 28], [-21, 15], [-15, 15], [-22, 3], [-18, 3],
  ]);
  shapeCel(ctx, pine, { fill: tone(2.3), shade: tone(1.5), line: S });
  shapeCel(ctx, shape.rect(-29, 28, 6, 7), { fill: tone(1.5), line: S });
}

// Creaky Manor: a pointed window onto the moon, and a ghost.
function picManor(ctx) {
  ctx.fillStyle = tone(2.25);
  ctx.fillRect(-50, -50, 100, 100);
  const arch = (x, w, top, spring, bottom) => {
    const p = new Path2D();
    p.moveTo(x - w, bottom);
    p.lineTo(x - w, spring);
    p.quadraticCurveTo(x - w, top + (spring - top) * 0.25, x, top);
    p.quadraticCurveTo(x + w, top + (spring - top) * 0.25, x + w, spring);
    p.lineTo(x + w, bottom);
    p.closePath();
    p.bounds = [x - w, top, w * 2, bottom - top];
    p.size = w * 2;
    return p;
  };
  const frame = arch(-10, 24, -40, -8, 26);
  shapeCel(ctx, frame, { fill: C.silver, shade: C.ash, line: S });
  const pane = arch(-10, 17, -30, -6, 22);
  ctx.save();
  ctx.clip(pane);
  ctx.fillStyle = tone(3.9);
  ctx.fillRect(-30, -32, 40, 56);
  cel(ctx, shape.oval(-3, -13, 11), { fill: C.paper, shade: tone(4.35), line: 0 });
  ctx.restore();
  ink(ctx, pane, D);
  seg(ctx, -10, -30, -10, 22, S);
  seg(ctx, -27, 0, 7, 0, S);
  shapeCel(ctx, shape.round(-38, 22, 56, 8, 3), { fill: C.silver, shade: C.ash, line: S });
  // The ghost.
  const ghost = new Path2D();
  ghost.moveTo(14, 30);
  ghost.lineTo(14, 4);
  ghost.arc(27, 4, 13, Math.PI, TAU);
  ghost.lineTo(40, 30);
  ghost.quadraticCurveTo(37, 34, 34.5, 30);
  ghost.quadraticCurveTo(32, 26, 29.5, 30);
  ghost.quadraticCurveTo(27, 34, 24, 30);
  ghost.quadraticCurveTo(21, 26, 19, 30);
  ghost.quadraticCurveTo(16.5, 34, 14, 30);
  ghost.closePath();
  ghost.bounds = [14, -9, 26, 41];
  ghost.size = 26;
  shapeCel(ctx, ghost, { fill: C.paper, shade: C.silver, line: S });
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.ellipse(23, 2, 2.4, 3.6, 0, 0, TAU);
  ctx.ellipse(31, 2, 2.4, 3.6, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(27, 11, 2.6, 3.2, 0, 0, TAU);
  ctx.fill();
}

// Inkwell Studio: an ink bottle and a brush on the desk.
function picStudio(ctx) {
  ctx.fillStyle = tone(4.62);
  ctx.fillRect(-50, -50, 100, 100);
  cel(ctx, shape.rect(-50, 24, 100, 30), { fill: tone(3.8) });
  seg(ctx, -50, 24, 50, 24, D);
  // Bottle.
  shapeCel(ctx, shape.round(-35, -6, 42, 32, 9), { fill: C.ink, line: S });
  shapeCel(ctx, shape.round(-24, -16, 20, 12, 3), { fill: C.ink, line: S });
  shapeCel(ctx, shape.round(-27, -23, 26, 8, 4), { fill: C.silver, shade: C.ash, line: S });
  shapeCel(ctx, shape.round(-28, 2, 28, 16, 3), { fill: C.paper, line: D });
  const drop = new Path2D();
  drop.moveTo(-14, 4.5);
  drop.quadraticCurveTo(-9, 10, -9.5, 12.5);
  drop.arc(-14, 12.5, 4.5, 0, Math.PI);
  drop.quadraticCurveTo(-19, 10, -14, 4.5);
  ctx.fillStyle = C.ink;
  ctx.fill(drop);
  seg(ctx, -31, 2, -31, 18, 2.4, C.slate);
  // Brush, leaning on the bottle with its wet tip on the desk.
  ctx.save();
  ctx.translate(16, 22);
  ctx.rotate(0.42);
  const handle = shape.round(-4.5, -62, 9, 42, 4.5);
  shapeCel(ctx, handle, { fill: tone(3.55), shade: tone(2.9), line: S });
  shapeCel(ctx, shape.round(-6.5, -24, 13, 9, 2), { fill: C.silver, shade: C.ash, line: S });
  const tip = new Path2D();
  tip.moveTo(-6, -15);
  tip.quadraticCurveTo(-7, -4, 0, 2);
  tip.quadraticCurveTo(7, -4, 6, -15);
  tip.closePath();
  tip.bounds = [-7, -15, 14, 17];
  tip.size = 14;
  shapeCel(ctx, tip, { fill: C.ink, line: S });
  ctx.restore();
  shapeCel(ctx, shape.lobes([[18, 27, 7, 3], [26, 26, 4, 2.4]]), { fill: C.ink, line: 0 });
}

// Jubilee Pier: a Ferris wheel and a balloon.
function picPier(ctx) {
  ctx.fillStyle = tone(4.62);
  ctx.fillRect(-50, -50, 100, 100);
  cel(ctx, shape.rect(-50, 28, 100, 30), { fill: tone(3.8) });
  seg(ctx, -50, 28, 50, 28, D);
  const cx = -8;
  const cy = -4;
  // Legs.
  for (const [x0, x1] of [[-1.5, -26], [1.5, 10]]) {
    shapeCel(ctx, shape.poly([[cx + x0 - 3, cy], [cx + x0 + 3, cy], [x1 + 3.5, 28], [x1 - 3.5, 28]]), { fill: C.silver, shade: C.ash, line: S });
  }
  // Wheel: rim, spokes, hub, six cars.
  const R = 28;
  const rim = new Path2D();
  rim.arc(cx, cy, R, 0, TAU);
  rim.arc(cx, cy, R - 6, 0, TAU, true);
  rim.bounds = [cx - R, cy - R, R * 2, R * 2];
  rim.size = 6;
  cel(ctx, rim, { fill: C.silver });
  for (let k = 0; k < 6; k++) {
    const a = (k * TAU) / 6 + 0.26;
    seg(ctx, cx + Math.cos(a) * 5, cy + Math.sin(a) * 5, cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6), 2.2);
  }
  const outer = new Path2D();
  outer.arc(cx, cy, R, 0, TAU);
  ink(ctx, outer, S);
  const inner = new Path2D();
  inner.arc(cx, cy, R - 6, 0, TAU);
  ink(ctx, inner, D);
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(cx, cy, 5.5, 0, TAU);
  ctx.fill();
  for (let k = 0; k < 6; k++) {
    const a = (k * TAU) / 6 + 0.26;
    const x = cx + Math.cos(a) * R;
    const y = cy + Math.sin(a) * R;
    shapeCel(ctx, shape.round(x - 5, y - 1, 10, 9, 3), { fill: k % 2 ? C.paper : C.ash, line: D });
  }
  // Balloon on a string.
  const string = new Path2D();
  string.moveTo(27, -2);
  string.bezierCurveTo(23, 6, 31, 12, 26, 22);
  ink(ctx, string, 2);
  shapeCel(ctx, shape.poly([[27, -6], [30.5, -1], [23.5, -1]]), { fill: C.paper, line: 2.4 });
  shapeCel(ctx, shape.oval(27, -18, 11, 13), { fill: C.paper, shade: C.silver, light: true, line: S });
}

const PICTURES = [picRiver, picMountains, picManor, picStudio, picPier];

// A zone medallion: a silver ring with a 4 px ink outline round its picture.
function medallion(ctx, zi, x, y, s = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const ring = shape.oval(0, 0, MED_R);
  cel(ctx, ring, { fill: C.silver, shade: tone(3.4) });
  const pic = shape.oval(0, 0, PIC_R);
  ctx.save();
  ctx.clip(pic);
  ctx.scale(PIC_R / 47, PIC_R / 47);
  PICTURES[zi](ctx);
  ctx.restore();
  ink(ctx, pic, D);
  ink(ctx, ring, LINE.prop);
  ctx.restore();
}

// A quiet padlock over a locked zone: silver, drawn in slate (a locked
// zone is not something to tap, so it stays below the open stops).
function padlock(ctx, x, y, s = 0.8) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const sh = new Path2D();
  sh.moveTo(-9, 0);
  sh.lineTo(-9, -9);
  sh.arc(0, -9, 9, Math.PI, TAU);
  sh.lineTo(9, 0);
  ink(ctx, sh, 8.5, C.slate);
  ink(ctx, sh, 3, C.silver);
  shapeCel(ctx, shape.round(-16, -3, 32, 26, 6), { fill: C.silver, shade: C.ash, line: LINE.small / s, outline: C.slate });
  ctx.fillStyle = C.slate;
  ctx.beginPath();
  ctx.arc(0, 7, 4, 0, TAU);
  ctx.fill();
  ctx.fillRect(-1.8, 8, 3.6, 8);
  ctx.restore();
}

// A locked zone recedes: its medallion and its ribbon under a paper wash
// (one path, so the overlap is not washed twice), then the quiet padlock.
function lockedZone(ctx, zi) {
  const [x, y] = ZONE_POS[zi];
  const p = new Path2D();
  p.arc(x, y, MED_R + 3, 0, TAU);
  const b = banners[zi];
  if (b) p.rect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
  ctx.fillStyle = alpha(C.paper, 0.5);
  ctx.fill(p);
  padlock(ctx, x, y - 2);
}

// ---------------------------------------------------------------- trail

let trail = null;
function trailDots() {
  if (trail) return trail;
  const ids = [];
  const pts = [];
  ZONES.forEach((z, zi) =>
    z.levels.forEach((id, li) => {
      ids.push(id);
      pts.push(nodePos(zi, li));
    }),
  );
  // A smooth curve through every stop; each leg between two stops gets its
  // own evenly spaced dots, centred on the free stretch between the stops.
  const n = pts.length;
  const clear = STOP_R + 8;
  // Room kept round each stop: its token, its reel badge and its stars.
  const keep = pts.flatMap(([px, py]) => [[px, py, clear], [px + BADGE[0], py + BADGE[1], 17], [px, py + STOP_R + 16, 33]]);
  const dots = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const leg = [];
    let len = 0;
    for (let k = 0; k <= 60; k++) {
      const t = k / 60;
      const f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      const x = f(p0[0], p1[0], p2[0], p3[0]);
      const y = f(p0[1], p1[1], p2[1], p3[1]);
      if (k) len += Math.hypot(x - leg[k - 1][0], y - leg[k - 1][1]);
      leg.push([x, y, len]);
    }
    const free = leg.filter(([x, y]) => keep.every(([kx, ky, kr]) => Math.hypot(kx - x, ky - y) >= kr));
    if (!free.length) continue;
    const from = free[0][2];
    const to = free[free.length - 1][2];
    const count = Math.floor((to - from) / 12) + 1;
    const first = (from + to) / 2 - ((count - 1) * 12) / 2;
    for (let d = 0; d < count; d++) {
      const at = first + d * 12;
      const j = Math.max(1, leg.findIndex((q) => q[2] >= at));
      const [x0, y0, s0] = leg[j - 1];
      const [x1, y1, s1] = leg[j];
      const u = (at - s0) / (s1 - s0 || 1);
      dots.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, i]);
    }
  }
  trail = { ids, dots };
  return trail;
}

function drawTrail(ctx) {
  const { ids, dots } = trailDots();
  const reached = new Path2D();
  const ahead = new Path2D();
  for (const [x, y, i] of dots) {
    const p = isUnlocked(ids[i + 1]) ? reached : ahead;
    p.moveTo(x + 2.6, y);
    p.arc(x, y, 2.6, 0, TAU);
  }
  ctx.fillStyle = C.ink;
  ctx.fill(reached);
  ctx.fillStyle = C.ash;
  ctx.fill(ahead);
}

// ---------------------------------------------------------------- stops

// A film-reel badge (a found reel).
function reelBadge(ctx, x, y, r) {
  reelIcon(ctx, x, y, r, { rim: C.paper });
}

// An open stop is a paper token standing on a 4 px ink lip, asking to be
// pressed; a beaten one is an ink token pressed down onto its lip, with a
// paper keyline. The star row and the reel badge stay put.

function stop(ctx, x, y, id, rec) {
  const done = !!rec?.done;
  const fy = done ? y + LIP : y;
  ctx.save();
  if (!done) {
    ctx.beginPath();
    ctx.arc(x, y + LIP, STOP_R, 0, TAU);
    ctx.fillStyle = C.ink;
    ctx.fill();
    ctx.lineWidth = LINE.prop;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
  }
  const face = shape.oval(x, fy, STOP_R);
  if (done) {
    ctx.fillStyle = C.ink;
    ctx.fill(face);
    ink(ctx, shape.oval(x, fy, STOP_R - 6), 2, C.paper);
  } else {
    cel(ctx, face, { fill: C.paper, shade: C.silver, depth: 5 });
  }
  ink(ctx, face, LINE.prop);
  ctx.font = `bold 18px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = done ? C.paper : C.ink;
  ctx.fillText(id, x, fy + 1);
  ctx.restore();
  starRow(ctx, x, y + STOP_R + 16, rec?.stars ?? 0, 7, true);
  if (rec?.reel) reelBadge(ctx, x + BADGE[0], y + BADGE[1], 8.5);
}

function lockedStop(ctx, x, y) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, TAU);
  ctx.fillStyle = C.paper;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.ash;
  ctx.stroke();
  ctx.restore();
}

// The hero's pilot's cap as he wears it, after hero.js (its CAP_AT, CAP_ROT
// and DOME, and its crown, fold and visor shapes): a tall white crown that
// is white right down to its base, with parallel sides, tipped back 41
// degrees on the back of his head, one fold line on its front, a short fat
// visor lying on his brow, and between the two the round black dome of his
// head. The crown, fold and visor are in cap space (origin: the middle of
// the crown's base; the crown rises along -y); the dome is in head space
// (origin: the middle of his round head), where the cap's origin sits at
// HERO_CAP.at, turned by HERO_CAP.rot. If hero.js changes his cap, copy the
// change here.
const HERO_CAP = { at: [2.1, -20.5], rot: -0.717, dome: [8.6, -35.8, 10.5] };
let capParts = null;
function capShapes() {
  if (capParts) return capParts;
  const crown = new Path2D();
  crown.moveTo(-11, -20);
  crown.arcTo(-11, -42.1, 11, -37.6, 4.5);
  crown.arcTo(11, -37.6, 11, 2.7, 3.5);
  crown.arcTo(11, 2.7, -11, -2.7, 1.2);
  crown.arcTo(-11, -2.7, -11, -42.1, 1.2);
  crown.closePath();
  // The fold: a lens of white between it and the crown's front edge.
  const fold = new Path2D();
  fold.moveTo(11, -23.8);
  fold.bezierCurveTo(8.6, -26.6, 2.8, -26.4, 3, -22);
  fold.bezierCurveTo(3.2, -17, 7, -11.5, 11, -8.2);
  // The visor is drawn where it lies on his brow, in head space, and carried
  // into cap space.
  const [ax, ay] = HERO_CAP.at;
  const c = Math.cos(-HERO_CAP.rot);
  const sn = Math.sin(-HERO_CAP.rot);
  const cap = (x, y) => [(x - ax) * c - (y - ay) * sn, (x - ax) * sn + (y - ay) * c];
  const visor = new Path2D();
  visor.moveTo(...cap(11.3, -25.1));
  visor.bezierCurveTo(...cap(16, -30.6), ...cap(23.4, -37.8), ...cap(29.4, -38.4));
  visor.bezierCurveTo(...cap(33.6, -38.8), ...cap(35.4, -33.6), ...cap(33.8, -29.6));
  visor.bezierCurveTo(...cap(32.6, -26.4), ...cap(30.6, -24.6), ...cap(27.2, -24.5));
  visor.bezierCurveTo(...cap(21, -24.3), ...cap(15, -24.4), ...cap(11.3, -25.1));
  visor.closePath();
  const [dx, dy, dr] = HERO_CAP.dome;
  const dome = new Path2D();
  dome.arc(dx, dy, dr, 0, TAU);
  return (capParts = { crown, fold, visor, dome });
}

// How the cap sits on its stop: its scale (head units to px), its outline,
// fold line and crown shadow (the hero's), the paper keyline round its
// crown and visor (so they stand off the page, the river and a black
// token), the point of his head space that sits on the token's top edge
// (the foot of the dome, a little ahead of the middle of his head), how
// far below that edge it sits, and how high the cap hops (px) and how far
// it rocks back (radians) at the top of each hop.
const CAP = { s: 0.88, line: 3.5, fold: 2.4, shade: 7.5, key: 2.5, at: [-3.5, -25.3], seat: 1, hop: 3, rock: 0.1 };
// The box the cap is drawn in, relative to its stop (part of the stop's
// tap target).
const CAP_BOX = { x: -26, y: -70, w: 60, h: 42 };
let capStop = null; // [x, y, id] of the stop wearing the cap, as last drawn

// A ring pulsing out from under the stop the cap is on (drawn before the
// stops, so it passes behind the token and its stars).
function pulse(ctx, x, y, t) {
  const k = (t * 0.8) % 1;
  ctx.save();
  ctx.lineWidth = 4;
  ctx.strokeStyle = alpha(C.ink, 0.7 * (1 - k));
  ctx.beginPath();
  ctx.arc(x, y + 2, STOP_R + 5 + k * 18, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

// The hero's cap on its stop, worn as he wears it: the stop's token is his
// round head, the dome sits on its top and the crown leans back over its
// shoulder. The cap (crown and visor) hops, rocks back and squashes a
// little each time it lands; the dome is the top of his head, so it stays
// put on the token.
function capMarker(ctx, x, y, t, sunk) {
  ctx.save();
  const base = ctx.getTransform();
  const p = (t * 1.1) % 1;
  const air = Math.sin(p * Math.PI);
  const land = Math.max(0, 1 - Math.min(p, 1 - p) / 0.12);
  const { crown, fold, visor, dome } = capShapes();
  const s = CAP.s;
  const seat = y + (sunk ? LIP : 0) - STOP_R + CAP.seat;
  ctx.translate(x, seat - air * CAP.hop);
  ctx.rotate(-CAP.rock * air);
  ctx.scale(s * (1 + 0.06 * land), s * (1 - 0.1 * land));
  ctx.translate(-CAP.at[0], -CAP.at[1]);
  const w = CAP.line / s;
  const onCap = (draw) => {
    ctx.save();
    ctx.translate(...HERO_CAP.at);
    ctx.rotate(HERO_CAP.rot);
    draw();
    ctx.restore();
  };
  onCap(() => {
    inkBehind(ctx, crown, (CAP.line / 2 + CAP.key) / s, C.paper);
    inkBehind(ctx, visor, (CAP.line / 2 + CAP.key) / s, C.paper);
  });
  // The dome has no line and no keyline: like his head, it melts into the
  // black of the token under it. It is drawn in head space as the cap sits
  // at rest (no hop, rock or squash), over the cap's keyline.
  ctx.save();
  ctx.setTransform(base);
  ctx.translate(x, seat);
  ctx.scale(s, s);
  ctx.translate(-CAP.at[0], -CAP.at[1]);
  ctx.fillStyle = C.ink;
  ctx.fill(dome);
  ctx.restore();
  onCap(() => {
    cel(ctx, crown, { fill: C.paper, shade: C.silver, depth: CAP.shade });
    ink(ctx, crown, w);
    ink(ctx, fold, CAP.fold / s);
    cel(ctx, visor, { fill: C.paper });
    ink(ctx, visor, w);
  });
  ctx.restore();
}

// ---------------------------------------------------------------- screen

export function mapButtons() {
  return [
    { id: "daily", x: MARGIN, y: FOOT_Y, w: 300, h: FOOT_H, label: "DAILY MATINEE" },
    { id: "booth", x: W - MARGIN - 300, y: FOOT_Y, w: 300, h: FOOT_H, label: "PROJECTION BOOTH" },
    { id: "sound", x: W / 2 - 100, y: FOOT_Y, w: 200, h: FOOT_H, label: "SOUND" },
  ];
}

function starIcon(ctx, x, y, r) {
  ctx.save();
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 === 0 ? r : r * 0.5;
    ctx.lineTo(x + Math.cos(a) * rr, y + 0.06 * r + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = C.ink;
  ctx.fill();
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.ink;
  ctx.stroke();
  ctx.restore();
}

function totals(ctx) {
  const y = TITLE_Y;
  ctx.save();
  // Stars, left margin.
  starIcon(ctx, MARGIN + 11, y, 12);
  spacedText(ctx, `${totalStars()} / 45`, MARGIN + 33, y + 1, 18, 3, { color: C.ink, align: "left" });
  // Reels, right margin.
  const w = spacedText(ctx, `${totalReels()} / 15`, W - MARGIN, y + 1, 18, 3, { color: C.ink, align: "right" });
  reelBadge(ctx, W - MARGIN - w - 22, y, 11);
  ctx.restore();
}

export function drawMap(ctx, t, muted, focus) {
  // The cached page matches the screen's scale (1.5 on a 1920 px wide
  // window, about 1.6 on a phone held sideways), between 1 and 3, and is
  // repainted when that changes. Drawn at its own size, it lands on the
  // screen's pixels one for one.
  const res = Math.min(3, Math.max(1, ctx.getTransform().a));
  if (!bg || bg.res !== res) bg = paintMap(res);
  ctx.drawImage(bg.canvas, 0, 0, bg.canvas.width / res, bg.canvas.height / res);
  steamer(ctx, t);
  totals(ctx);
  drawTrail(ctx);
  ZONES.forEach((z, zi) => {
    if (!isUnlocked(z.levels[0])) lockedZone(ctx, zi);
  });
  capStop = null;
  ZONES.forEach((z, zi) => {
    const li = z.levels.indexOf(focus);
    if (li >= 0 && isUnlocked(focus)) capStop = [...nodePos(zi, li), focus];
  });
  if (capStop) pulse(ctx, capStop[0], capStop[1], t);
  ZONES.forEach((z, zi) => {
    z.levels.forEach((id, li) => {
      const [x, y] = nodePos(zi, li);
      if (!isUnlocked(id)) lockedStop(ctx, x, y);
      else stop(ctx, x, y, id, levelRecord(id));
    });
  });
  if (capStop) capMarker(ctx, capStop[0], capStop[1], t, isDone(capStop[2]));
  for (const b of mapButtons()) {
    const label = b.id === "sound" ? (muted ? "SOUND: OFF" : "SOUND: ON") : b.label;
    button(ctx, b, label, { style: "dark", size: 18, spacing: 3 });
  }
}

// The stop a tap on a zone's medallion or ribbon opens: its first open stop
// not yet beaten, else its first stop. Null while the zone is locked.
function zoneStop(zi) {
  const open = ZONES[zi].levels.filter(isUnlocked);
  if (!open.length) return null;
  return open.find((id) => !isDone(id)) ?? open[0];
}

// Returns { level } or { button } or null.
export function mapTap(x, y) {
  for (const b of mapButtons()) if (inside(x, y, b, TAP_PAD)) return { button: b.id };
  if (capStop && isUnlocked(capStop[2])) {
    const [cx, cy, id] = capStop;
    if (inside(x - cx, y - cy, CAP_BOX)) return { level: id };
  }
  for (let zi = 0; zi < ZONES.length; zi++) {
    const levels = ZONES[zi].levels;
    for (let li = 0; li < levels.length; li++) {
      const [nx, ny] = nodePos(zi, li);
      if (inside(x - nx, y - ny, STOP_HIT) && isUnlocked(levels[li])) return { level: levels[li] };
    }
  }
  for (let zi = 0; zi < ZONES.length; zi++) {
    const [zx, zy] = ZONE_POS[zi];
    const onRibbon = banners[zi] && inside(x, y, banners[zi]);
    if (Math.hypot(x - zx, y - zy) < MED_R + 8 || onRibbon) {
      const id = zoneStop(zi);
      return id ? { level: id } : null;
    }
  }
  return null;
}

// A zone's medallion, for lobby cards in the booth. s scales it (1 = map size,
// 60 px radius).
export function zoneVignette(ctx, zi, x, y, s = 1) {
  medallion(ctx, zi, x, y, s);
}
