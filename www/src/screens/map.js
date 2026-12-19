// The journey map: a clean parchment page with the river running through
// it, a round medallion for each zone and a dotted trail linking every level
// stop. Tap a stop to see its card.
//
// Layout grid: 56 px page margins; the header (totals, title) and the footer
// (buttons) sit on those margins. Medallions alternate above and below the
// river; each zone's three stops hug its medallion on the river side.
import { PALETTE as C, SERIF } from "../art/palette.js";
import { TAU, makeLayer, layerRes, LINE, shape, cel, shapeCel, ink, inkBehind, tone, alpha } from "../art/ink.js";
import { spacedText } from "../art/draw.js";
import { CONFIG } from "../config.js";
import { ZONES } from "../zones/index.js";
import { levelDef } from "../levels/index.js";
import { levelRecord, isDone, totalStars, totalReels } from "../storage.js";
import { button, inside, starRow, reelIcon } from "./common.js";

const W = CONFIG.width;
const H = CONFIG.height;

const MARGIN = 56;
const TITLE_Y = 52;
const FOOT_Y = 634;
const FOOT_H = 46;

export const ZONE_POS = [
  [190, 176],
  [415, 532],
  [640, 176],
  [865, 532],
  [1090, 176],
];
const MED_R = 60; // medallion
const PIC_R = 51; // the picture inside its frame (pictures are drawn for 47)
const STOP_R = 24; // a level stop (48 px across; its tap target is 60)
const STOP_ARC = [
  [-70, 104],
  [0, 114],
  [70, 104],
];

export function nodePos(zi, li) {
  const [zx, zy] = ZONE_POS[zi];
  const up = zy > 400; // lower-row zones put their stops above the medallion
  const [dx, dy] = STOP_ARC[li];
  return [zx + dx, up ? zy - dy - 4 : zy + dy];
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

function riverY(x) {
  return 364 + 8 * Math.sin(x * 0.0096 + 0.5) + 3 * Math.sin(x * 0.027 + 1.3);
}

function paintMap() {
  const lay = makeLayer(W, H, layerRes());
  const { ctx } = lay;
  // Parchment: paper in the middle, silver toward the edges. No texture.
  const g = ctx.createRadialGradient(W / 2, 370, 150, W / 2, 370, 760);
  g.addColorStop(0, C.paper);
  g.addColorStop(0.45, C.paper);
  g.addColorStop(1, C.silver);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  paintRiver(ctx);
  // Names ride on the side away from the river.
  ZONES.forEach((z, i) => {
    const [x, y] = ZONE_POS[i];
    medallion(ctx, i, x, y);
    banner(ctx, z.name, x, y > 400 ? y + MED_R + 2 : y - MED_R - 2);
  });
  compass(ctx, 150, 512, 40);
  helm(ctx, W - 150, 512, 40);
  paintBorder(ctx);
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

// A bold ink double rule with square corner blocks.
function paintBorder(ctx) {
  ctx.save();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 6;
  ctx.strokeRect(17, 17, W - 34, H - 34);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(27.5, 27.5, W - 55, H - 55);
  ctx.fillStyle = C.ink;
  for (const [x, y] of [[14, 14], [W - 30, 14], [14, H - 30], [W - 30, H - 30]]) ctx.fillRect(x, y, 16, 16);
  ctx.restore();
}

// The river: one clean ribbon, its lower bank a shade darker, a few short
// paper ripples. It runs off both sides of the page under the border.
function paintRiver(ctx) {
  const top = [];
  const mid = [];
  const bot = [];
  for (let x = -12; x <= W + 12; x += 6) {
    const y = riverY(x);
    const s = (riverY(x + 1) - riverY(x - 1)) / 2;
    const n = Math.hypot(1, s);
    const nx = -s / n;
    const ny = 1 / n;
    top.push([x - nx * 21, y - ny * 21]);
    mid.push([x + nx * 9, y + ny * 9]);
    bot.push([x + nx * 21, y + ny * 21]);
  }
  ctx.fillStyle = tone(3.85);
  ctx.fill(shape.poly([...top, ...bot.slice().reverse()]));
  ctx.fillStyle = tone(3.35);
  ctx.fill(shape.poly([...mid, ...bot.slice().reverse()]));
  ctx.save();
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  // Ripples sit under the zones, clear of where the trail crosses.
  for (const x of [70, 190, 415, 640, 865, 1090, 1210]) {
    const y = riverY(x) - 6;
    ctx.beginPath();
    ctx.moveTo(x - 9, y);
    ctx.lineTo(x + 9, riverY(x + 18) - 6);
    ctx.stroke();
  }
  ctx.restore();
}

// A zone name on a swallow-tailed ribbon across the foot of its medallion.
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
}

// ---------------------------------------------------------------- medallions
//
// Each picture is drawn around (0, 0) inside a circle of radius PIC_R (43),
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

// A bold padlock: ink shackle, silver body, ink keyhole.
function padlock(ctx, x, y, s = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const sh = new Path2D();
  sh.moveTo(-9, 0);
  sh.lineTo(-9, -9);
  sh.arc(0, -9, 9, Math.PI, TAU);
  sh.lineTo(9, 0);
  ink(ctx, sh, 9.5);
  ink(ctx, sh, 3.5, C.silver);
  shapeCel(ctx, shape.round(-16, -3, 32, 26, 6), { fill: C.silver, shade: C.ash, line: LINE.prop });
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(0, 7, 4, 0, TAU);
  ctx.fill();
  ctx.fillRect(-1.8, 8, 3.6, 8);
  ctx.restore();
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
  const keep = pts.flatMap(([px, py]) => [[px, py, clear], [px + 20, py + 15, 17], [px, py + STOP_R + 16, 33]]);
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

function stop(ctx, x, y, id, rec) {
  const done = !!rec?.done;
  ctx.save();
  ctx.lineWidth = LINE.prop;
  ctx.strokeStyle = C.ink;
  // The token stands on a 4 px ink lip.
  ctx.beginPath();
  ctx.arc(x, y + 4, STOP_R, 0, TAU);
  ctx.fillStyle = C.ink;
  ctx.fill();
  ctx.stroke();
  const face = shape.oval(x, y, STOP_R);
  if (done) {
    ctx.fillStyle = C.ink;
    ctx.fill(face);
    ink(ctx, shape.oval(x, y, STOP_R - 6), 2, C.paper);
  } else {
    cel(ctx, face, { fill: C.paper, shade: C.silver, depth: 5 });
  }
  ink(ctx, face, LINE.prop);
  ctx.font = `bold 18px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = done ? C.paper : C.ink;
  ctx.fillText(id, x, y + 1);
  ctx.restore();
  starRow(ctx, x, y + STOP_R + 16, rec?.stars ?? 0, 7, true);
  if (rec?.reel) reelBadge(ctx, x + 20, y + 15, 8.5);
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

// The hero's tall white cap (white crown, black band, white visor, worn
// tipped back), perched on the stop he is at and hopping, with a pulse
// ring round the stop.
let capParts = null;
function capShapes() {
  if (capParts) return capParts;
  const crown = new Path2D();
  crown.moveTo(-9.5, 2);
  crown.bezierCurveTo(-10.3, -9, -11.4, -20, -12, -27.5);
  crown.bezierCurveTo(-12.8, -35, -8, -38.5, 0, -38.5);
  crown.bezierCurveTo(8, -38.5, 12.8, -35, 12, -27.5);
  crown.bezierCurveTo(11.4, -20, 10.3, -9, 9.5, 2);
  crown.closePath();
  crown.bounds = [-12.4, -38.5, 24.8, 40.5];
  crown.size = 24;
  const band = new Path2D();
  band.moveTo(-12.8, -5.5);
  band.bezierCurveTo(-9, -12.5, 8, -12.5, 13.5, -7);
  band.bezierCurveTo(16.5, -4.5, 16, 1, 12, 2.5);
  band.quadraticCurveTo(0, 6.5, -12.2, 2);
  band.bezierCurveTo(-14, 0.5, -14, -3.5, -12.8, -5.5);
  band.closePath();
  const a = 0.42;
  const at = ([u, v]) => [12.5 + u * Math.cos(a) - v * Math.sin(a), 1 + u * Math.sin(a) + v * Math.cos(a)];
  const v = [[-1, -6], [5, -8.6], [12, -7.6], [16, -3.6], [18.6, -0.5], [17, 5.6], [12, 5.7], [7, 6], [2, 6], [-1, 4.5]].map(at);
  const visor = new Path2D();
  visor.moveTo(...v[0]);
  visor.bezierCurveTo(...v[1], ...v[2], ...v[3]);
  visor.bezierCurveTo(...v[4], ...v[5], ...v[6]);
  visor.bezierCurveTo(...v[7], ...v[8], ...v[9]);
  visor.closePath();
  visor.bounds = [10, -6, 21, 14];
  visor.size = 10;
  return (capParts = { crown, band, visor });
}

// The box the cap is drawn in, relative to its stop (part of the stop's
// tap target).
const CAP_BOX = { x: -24, y: -STOP_R - 34, w: 50, h: 36 };
let capStop = null; // [x, y, id] of the stop wearing the cap, as last drawn

function capMarker(ctx, x, y, t) {
  const k = (t * 0.8) % 1;
  ctx.save();
  ctx.lineWidth = 4;
  ctx.strokeStyle = alpha(C.ink, 0.7 * (1 - k));
  ctx.beginPath();
  ctx.arc(x, y + 2, STOP_R + 5 + k * 18, 0, TAU);
  ctx.stroke();
  const hop = Math.abs(Math.sin(t * 3.4)) * 5;
  const s = 0.74;
  const { crown, band, visor } = capShapes();
  ctx.translate(x - 5, y - STOP_R + 7 - hop);
  ctx.rotate(-0.32);
  ctx.scale(s, s);
  const w = S / s;
  shapeCel(ctx, visor, { fill: C.paper, shade: C.silver, line: w });
  shapeCel(ctx, crown, { fill: C.paper, shade: C.silver, line: w });
  ctx.fillStyle = C.ink;
  ctx.fill(band);
  ink(ctx, band, w);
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
  if (!bg) bg = paintMap();
  ctx.drawImage(bg.canvas, 0, 0, W, H);
  totals(ctx);
  drawTrail(ctx);
  ZONES.forEach((z, zi) => {
    if (isUnlocked(z.levels[0])) return;
    const [x, y] = ZONE_POS[zi];
    ctx.fillStyle = alpha(C.paper, 0.62);
    ctx.beginPath();
    ctx.arc(x, y, PIC_R, 0, TAU);
    ctx.fill();
    padlock(ctx, x, y - 2);
  });
  capStop = null;
  ZONES.forEach((z, zi) => {
    z.levels.forEach((id, li) => {
      const [x, y] = nodePos(zi, li);
      if (!isUnlocked(id)) lockedStop(ctx, x, y);
      else {
        stop(ctx, x, y, id, levelRecord(id));
        if (focus === id) capStop = [x, y, id];
      }
    });
  });
  if (capStop) capMarker(ctx, capStop[0], capStop[1], t);
  for (const b of mapButtons()) {
    const label = b.id === "sound" ? (muted ? "SOUND: OFF" : "SOUND: ON") : b.label;
    button(ctx, b, label, { style: "dark", size: 18, spacing: 3 });
  }
}

// Returns { level } or { button } or null.
export function mapTap(x, y) {
  for (const b of mapButtons()) if (inside(x, y, b)) return { button: b.id };
  if (capStop && isUnlocked(capStop[2])) {
    const [cx, cy, id] = capStop;
    if (inside(x - cx, y - cy, CAP_BOX)) return { level: id };
  }
  for (let zi = 0; zi < ZONES.length; zi++) {
    const levels = ZONES[zi].levels;
    for (let li = 0; li < levels.length; li++) {
      const [nx, ny] = nodePos(zi, li);
      if (Math.hypot(x - nx, y - ny) < 30 && isUnlocked(levels[li])) return { level: levels[li] };
    }
  }
  return null;
}

// A zone's medallion, for lobby cards in the booth. s scales it (1 = map size,
// 52 px radius).
export function zoneVignette(ctx, zi, x, y, s = 1) {
  medallion(ctx, zi, x, y, s);
}
