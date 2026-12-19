// Switchback Mountains: a bright alpine morning. Snow-capped peaks far off,
// two rolling pine ridges with a mine trestle and a water tank, mist rising
// out of the chasm, chunky rock mesas to run on, boulders, rope swings hung
// from pine branches, a hoist lift, and the Captain in a runaway steam mine
// cart.
//
// The backdrop keeps the River's rules (see ../scenery.js):
//   Value   Flat tones, one or two per layer, each nearer layer a step
//           darker than the one behind it. Behind the play band (y 280..600)
//           nothing is darker than ash. Paper back there is only the sun, the
//           clouds and the snowcaps, and never one long unbroken line: on the
//           playfield that marks a surface to land on.
//   Line    None in the backdrop.
//   Detail  Few, big, round shapes with empty space between them.
// The playfield speaks the River's platform language (see entities/dock.js):
// a paper top means "you can land here".
import { CONFIG } from "../../config.js";
import { LINE, rng, cached, makeLayer, layerRes, shape, cel, shapeCel, ink, inkBehind, rope, tone, alpha } from "../ink.js";
import { registerChaser } from "../../entities/chasers.js";
import { Chaser, captain } from "../../entities/chaser.js";
import { C, TAU, W, H, periodic, paintSky, sunDisc, paintCloud, crow } from "./common.js";

// The value plan, far to near. tone(): 5 paper, 4 silver, 3 ash, 2 slate,
// 1 charcoal, 0 ink.
const SKY = [[0, C.silver], [0.35, tone(4.15)], [0.8, C.paper], [1, C.paper]];
const SKY_H = 560;
const SUN = { x: 1010, y: 150, r: 56 };
const CLOUD_BELLY = tone(3.95);
const PEAKS = { w: 3000, top: 120, base: 330, parallax: 0.04, fill: tone(4.1), shade: tone(3.86) };
const RIDGES = [
  // top: layer y on screen; crest: the ridge line in the layer; terms: its roll.
  { w: 3400, top: 300, crest: 64, parallax: 0.1, fill: tone(3.88), tree: [tone(3.64), tone(3.44)], treeH: [28, 44], gap: [120, 260], terms: [[20, 2, 0.4], [11, 5, 1.9], [5, 9, 0.7]], seed: 5 },
  { w: 3600, top: 380, crest: 54, parallax: 0.2, fill: tone(3.56), tree: [tone(3.3), tone(3.1)], treeH: [42, 66], gap: [230, 420], terms: [[16, 3, 2.2], [9, 7, 0.3], [4, 13, 1.1]], seed: 9 },
];
const MARK = [tone(3.42), tone(3.22)]; // the landmarks on the near ridge: lit, shade
const MIST_W = 1600;
const MIST = [
  // top: where the band's lobes sit; lobe: [spacing, height]. The first
  // lifts the playfield off the ridges; below it the chasm darkens.
  { top: 488, parallax: 0.3, fill: tone(4.3), lobe: [150, 16], seed: 2 },
  { top: 560, parallax: 0.55, fill: tone(3.72), lobe: [190, 18], seed: 4 },
  { top: 618, parallax: 0.8, fill: tone(3.42), lobe: [230, 22], seed: 6 },
  { top: 672, parallax: 1.05, fill: tone(3.12), lobe: [260, 24], seed: 8 },
];
const FRONT = { w: 3600, top: 640, parallax: 1.35 };

let L = null;

function paintAll() {
  const res = layerRes();
  L = {
    sky: paintSky(res, SKY_H, SKY, 0, (ctx) => sunDisc(ctx, SUN.x, SUN.y, SUN.r)),
    clouds: [3, 8, 13].map((seed) => paintCloud(res, seed, { belly: CLOUD_BELLY, ink: null })),
    peaks: paintPeaks(res),
    ridges: RIDGES.map((R, i) => paintRidge(res, R, i)),
    mist: MIST.map((M) => paintMist(res, M)),
    front: paintFront(res),
  };
}

// ---------------------------------------------------------------- helpers

const hash = (n, k) => Math.abs(Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1;

// A flat shape with softly rounded corners: the fill plus a stroke of the
// same colour, `round` px wide each side.
function flat(ctx, path, color, round = 1.5) {
  ctx.fillStyle = color;
  ctx.fill(path);
  if (round > 0) {
    ctx.strokeStyle = color;
    ctx.lineWidth = round * 2;
    ctx.lineJoin = "round";
    ctx.stroke(path);
  }
}

function dot(ctx, x, y, r, color = C.ink) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function stroke(ctx, pts, w, color = C.ink, cap = "round") {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = cap;
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

// Paint a sprite once, with its origin at (ox, oy) of a w x h box, and draw
// it with that origin at (x, y). The key names everything the picture
// depends on.
function stamp(ctx, key, w, h, ox, oy, x, y, paint) {
  const spr = cached(key, w, h, (c) => {
    c.translate(ox, oy);
    paint(c);
  });
  ctx.drawImage(spr.canvas, x - ox, y - oy, w, h);
}

// Layer edges are snapped to whole device pixels, so the layer behind never
// shows through as a hairline where two copies of a layer meet.
let gridScale = 1;
let gridShift = 0;

function readGrid(ctx) {
  const m = ctx.getTransform?.();
  gridScale = m?.a || 1;
  gridShift = m?.e || 0;
}

const snap = (x) => (Math.round(x * gridScale + gridShift) - gridShift) / gridScale;

function tile(ctx, lay, offset, y) {
  const w = lay.w;
  let x = -(((offset % w) + w) % w);
  for (; x < W; x += w) {
    const x0 = snap(x);
    ctx.drawImage(lay.canvas, x0, y, snap(x + w) - x0, lay.h);
  }
}

// ---------------------------------------------------------------- sky

// Two or three clouds on screen, drifting slowly and squashing on the beat.
function drawClouds(ctx, camX, g) {
  const span = 640;
  const off = camX * 0.05 + g.time * 7;
  const first = Math.floor(off / span);
  const k = 1 + (g.beat ?? 0) * 0.05;
  for (let i = -1; i < 4; i++) {
    const cell = first + i;
    const sc = 0.56 + hash(cell, 2) * 0.34;
    const cx = cell * span - off + hash(cell, 1) * 220;
    const bottom = 128 + hash(cell, 3) * 96;
    const cl = L.clouds[((cell % 3) + 3) % 3];
    ctx.save();
    ctx.translate(cx + 220 * sc, bottom);
    ctx.scale(sc * k, sc / k);
    ctx.drawImage(cl.canvas, -220, -158, cl.w, cl.h);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- far peaks

// Centre x, height, left and right half-width of each peak on the layer.
const PEAK_LIST = [
  [270, 236, 250, 270],
  [660, 176, 220, 236],
  [1010, 272, 286, 300],
  [1450, 204, 256, 244],
  [1830, 252, 262, 296],
  [2250, 184, 236, 228],
  [2630, 262, 292, 270],
];

function paintPeaks(res) {
  const { w, base } = PEAKS;
  const lay = makeLayer(w, base + 10, res);
  // The tallest first: the smaller peaks stand in front of them.
  for (const p of [...PEAK_LIST].sort((a, b) => b[1] - a[1])) peak(lay.ctx, base, ...p);
  return lay;
}

// One peak: a broad cone with slightly hollow flanks and a rounded tip, its
// right face in shadow, and one crisp paper snowcap with a scalloped hem.
function peak(ctx, base, x, h, lw, rw) {
  // A point on the left (side -1) or right (side 1) flank, u = 0 at the
  // foot to 1 at the tip.
  const at = (side, u) => [x + side * (side < 0 ? lw : rw) * (1 - u), base - h * u ** 1.25];
  const tip = 0.92;
  const trace = (p, u0, u1) => {
    for (let u = u0; u < tip; u += 0.04) p.lineTo(...at(-1, u));
    p.lineTo(...at(-1, tip));
    p.quadraticCurveTo(x + (rw - lw) * 0.02, base - h - 4, ...at(1, tip));
    for (let u = tip - 0.04; u > u1; u -= 0.04) p.lineTo(...at(1, u));
    p.lineTo(...at(1, u1));
  };
  const body = new Path2D();
  body.moveTo(x - lw, base + 10);
  trace(body, 0, 0);
  body.lineTo(x + rw, base + 10);
  body.closePath();
  ctx.fillStyle = PEAKS.fill;
  ctx.fill(body);
  // The face turned away from the light.
  ctx.save();
  ctx.clip(body);
  flat(ctx, shape.poly([[x, base - h - 10], [x + rw * 0.07, base - h * 0.55], [x + rw * 0.24, base + 10], [x + rw + 10, base + 10], [x + rw + 10, base - h - 10]]), PEAKS.shade, 0);
  ctx.restore();
  // The snowcap, its hem hanging in rounded drips.
  const c0 = 0.64;
  const c1 = 0.69;
  const [lx, ly] = at(-1, c0);
  const [rx, ry] = at(1, c1);
  const cap = new Path2D();
  cap.moveTo(lx, ly);
  trace(cap, c0, c1);
  const n = h > 220 ? 3 : 2;
  for (let k = 0; k < n; k++) {
    const t0 = k / n;
    const t1 = (k + 1) / n;
    const mx = rx + ((lx - rx) * (t0 + t1)) / 2;
    const my = ry + ((ly - ry) * (t0 + t1)) / 2;
    cap.quadraticCurveTo(mx, my + h * (k % 2 ? 0.1 : 0.15), rx + (lx - rx) * t1, ry + (ly - ry) * t1);
  }
  cap.closePath();
  flat(ctx, cap, C.paper, 1.5);
}

// ---------------------------------------------------------------- ridges

// A conifer: three stacked flat triangles on a stub of trunk, the half away
// from the light one step darker.
function fir(ctx, x, base, h, [fill, shade]) {
  ctx.fillStyle = shade;
  ctx.fillRect(x - h * 0.045, base - h * 0.2, h * 0.09, h * 0.2 + 4);
  const tree = new Path2D();
  for (let i = 0; i < 3; i++) {
    const tb = base - h * (0.12 + i * 0.23);
    const tw = h * (0.32 - i * 0.07);
    const tt = base - h * (0.52 + i * 0.24);
    tree.moveTo(x - tw, tb);
    tree.lineTo(x, tt);
    tree.lineTo(x + tw, tb);
    tree.closePath();
  }
  flat(ctx, tree, fill, 1.2);
  ctx.save();
  ctx.clip(tree);
  ctx.fillStyle = shade;
  ctx.fillRect(x + h * 0.02, base - h - 4, h * 0.4, h + 4);
  ctx.restore();
}

// The landmarks of the near ridge, one every few screens: [x on the layer, kind].
const MARKS = [[520, "trestle"], [1420, "tank"], [2330, "trestle"], [3200, "tank"]];
const TRESTLE = { half: 170, dip: 62 }; // half its length, and how deep the gully under it is

// Each ridge layer has `pad` px of room above its top for the trees and
// landmarks standing on the crest.
function paintRidge(res, R, i) {
  const pad = 170;
  const h = H - R.top;
  const lay = makeLayer(R.w, h + pad, res);
  const { ctx } = lay;
  ctx.translate(0, pad);
  const r = rng(R.seed * 37);
  const marks = i === 1 ? MARKS : [];
  const crest = (x) => {
    let y = R.crest + periodic(x, R.w, R.terms);
    for (const [mx, kind] of marks) if (kind === "trestle") y += TRESTLE.dip * Math.exp(-(((x - mx) / (TRESTLE.half * 0.62)) ** 2));
    return y;
  };
  ctx.fillStyle = R.fill;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= R.w; x += 8) ctx.lineTo(x, crest(x));
  ctx.lineTo(R.w, h);
  ctx.closePath();
  ctx.fill();

  // A sparse rhythm of firs along the crest, in clumps of one to three.
  for (let x = r.range(40, 140); x < R.w - 60; x += r.range(...R.gap)) {
    if (marks.some(([mx]) => Math.abs(x - mx) < 250)) continue;
    const n = r() < 0.35 ? 1 : r() < 0.7 ? 2 : 3;
    const big = r.range(...R.treeH);
    for (let k = 0; k < n; k++) {
      const th = big * (k === n - 1 ? 1 : r.range(0.7, 0.85));
      const tx = x + (k - (n - 1) / 2) * big * 0.42;
      fir(ctx, tx, crest(tx) + 5, th, R.tree);
    }
  }
  for (const [mx, kind] of marks) {
    if (kind === "trestle") trestle(ctx, mx, (crest(mx - TRESTLE.half) + crest(mx + TRESTLE.half)) / 2, crest);
    else tank(ctx, mx, crest(mx) + 4);
  }
  return { ...lay, pad };
}

// A mine trestle across a gully: a deck on timber bents with one brace each.
function trestle(ctx, x, deck, crest) {
  const [lit, dark] = MARK;
  const x0 = x - TRESTLE.half;
  const x1 = x + TRESTLE.half;
  for (let bx = x0 + 34; bx < x1 - 20; bx += 56) {
    const foot = crest(bx) + 8;
    stroke(ctx, [[bx - 7, deck], [bx - 15, foot]], 5, dark);
    stroke(ctx, [[bx + 7, deck], [bx + 15, foot]], 5, dark);
    const mid = (deck + foot) / 2;
    if (foot - deck > 30) stroke(ctx, [[bx - 9, deck + 8], [bx + 12, mid + 6], [bx - 12, foot - 6]], 3, dark);
  }
  flat(ctx, shape.rect(x0 - 20, deck - 8, x1 - x0 + 40, 9), lit, 1);
}

// A water tank on stilts: a round-cornered tub with one hoop, a cone roof,
// legs with a cross brace and a spout.
function tank(ctx, x, base) {
  const [lit, dark] = MARK;
  stroke(ctx, [[x - 28, base], [x - 19, base - 66]], 6, dark);
  stroke(ctx, [[x + 28, base], [x + 19, base - 66]], 6, dark);
  stroke(ctx, [[x - 24, base - 18], [x + 21, base - 54]], 3.5, dark);
  stroke(ctx, [[x + 24, base - 18], [x - 21, base - 54]], 3.5, dark);
  stroke(ctx, [[x + 30, base - 84], [x + 46, base - 84], [x + 46, base - 70]], 4, dark);
  flat(ctx, shape.round(x - 34, base - 118, 68, 54, 12), lit, 0);
  ctx.fillStyle = dark;
  ctx.fillRect(x - 34, base - 94, 68, 5);
  flat(ctx, shape.poly([[x - 40, base - 115], [x, base - 146], [x + 40, base - 115]]), dark, 2.5);
}

// ---------------------------------------------------------------- mist

// A band of mist over the chasm: one flat tone with a row of soft round
// lobes along its top. Nearer bands are darker.
function paintMist(res, M) {
  const [cell, tall] = M.lobe;
  const lip = tall + 4;
  const lay = makeLayer(MIST_W, H - M.top + lip, res);
  const { ctx } = lay;
  const r = rng(M.seed * 13);
  ctx.fillStyle = M.fill;
  ctx.fillRect(0, lip, MIST_W, lay.h - lip);
  const n = Math.round(MIST_W / cell);
  const sp = MIST_W / n;
  ctx.beginPath();
  for (let k = 0; k < n; k++) {
    const cx = (k + 0.5 + r.range(-0.15, 0.15)) * sp;
    const rx = sp * r.range(0.6, 0.78);
    const ry = tall * r.range(0.55, 1);
    for (const dx of [-MIST_W, 0, MIST_W]) {
      ctx.moveTo(cx + dx - rx, lip + 1);
      ctx.ellipse(cx + dx, lip + 1, rx, ry, 0, Math.PI, TAU);
    }
  }
  ctx.fill();
  return { ...lay, lip };
}

// ---------------------------------------------------------------- foreground

// Dark fir tops along the very bottom of the frame, a clump every screen or
// so: the ridges' firs, near and dark, lit side charcoal. They stay below y
// 640, under everything that is played on.
function paintFront(res) {
  const lay = makeLayer(FRONT.w, H - FRONT.top, res);
  const r = rng(91);
  for (let x = 420; x < FRONT.w - 300; x += r.range(1000, 1450)) {
    fir(lay.ctx, x, lay.h + 70, r.range(130, 150), [C.charcoal, C.ink]);
    if (r() < 0.7) fir(lay.ctx, x + r.range(60, 78), lay.h + 70, r.range(96, 110), [C.charcoal, C.ink]);
  }
  return lay;
}

// ---------------------------------------------------------------- per-frame drawing

export function drawBackground(ctx, camX, g) {
  if (!L) paintAll();
  readGrid(ctx);
  ctx.drawImage(L.sky.canvas, 0, 0, W, L.sky.h);
  drawClouds(ctx, camX, g);
  tile(ctx, L.peaks, camX * PEAKS.parallax, PEAKS.top);
  RIDGES.forEach((R, i) => tile(ctx, L.ridges[i], camX * R.parallax, R.top - L.ridges[i].pad));
  MIST.forEach((M, i) => tile(ctx, L.mist[i], camX * M.parallax, M.top - L.mist[i].lip));
}

export function drawForeground(ctx, camX, g) {
  if (!L) paintAll();
  readGrid(ctx);
  tile(ctx, L.front, camX * FRONT.parallax, FRONT.top);
}

// ---------------------------------------------------------------- the mesas

// A mesa: a cap rock you run on (a paper tread on a silver slab), standing
// out a little over the rock face below it and casting a flat dark band on
// it; the face pale with one shadow facet and a few bold cracks; a darker
// base. Small stumps stand at both ends, where the crows perch.
const MESA = {
  slab: 26, // the cap rock; its top is the surface
  tread: 11, // the paper strip on top
  shadow: 12, // the dark band the cap casts on the face
  inset: 7, // how far the face stands back from the cap's ends
  base: 128, // where the darker base starts, below the top
  face: tone(4.25),
  facet: tone(3.2),
  baseFill: tone(2.55),
  baseShade: tone(2.1),
};

function ledge(ctx, d, g) {
  const depth = H - d.y + 24;
  stamp(ctx, `mtn:ledge:${d.x}:${d.y}:${d.w}`, d.w + 28, depth + 40, 14, 36, d.x, d.y, (c) => paintMesa(c, d.w, depth, d.x));
  // The stumps squash on the beat, like the River's bollards.
  const s = 1 + (g?.beat ?? 0) * 0.1;
  for (const px of [d.x + 16, d.x + d.w - 16]) {
    ctx.save();
    ctx.translate(px, d.y);
    ctx.scale(1 / Math.sqrt(s), s);
    stamp(ctx, "mtn:stump", 40, 40, 20, 35, 0, 0, paintStump);
    ctx.restore();
  }
}

// Local coordinates: the top left corner of the surface is the origin.
function paintMesa(ctx, w, depth, seed) {
  const r = rng(seed * 7 + 11);
  const { slab, tread, shadow, inset, base } = MESA;
  const l = inset;
  const rr = w - inset;
  const top = slab - 6;
  // The face narrows a little toward the bottom, with a slight bulge.
  const face = new Path2D();
  face.moveTo(l, top);
  face.lineTo(rr, top);
  face.quadraticCurveTo(rr + 6, top + 44, rr - 4, top + 96);
  face.lineTo(rr - 10, depth);
  face.lineTo(l + 10, depth);
  face.lineTo(l + 4, top + 96);
  face.quadraticCurveTo(l - 6, top + 44, l, top);
  face.closePath();
  const fw = Math.min(120, Math.max(40, w * 0.15)); // width of the shadow facet at the top
  const facet = shape.poly([[rr - fw, top], [rr - fw * 0.62, top + 60], [rr - fw * 0.5, depth + 4], [w + 20, depth + 4], [w + 20, top]]);
  const foot = new Path2D(); // the darker base, its top edge one long gentle wave
  foot.moveTo(-10, depth + 4);
  for (let x = -10; x <= w + 10; x += 16) foot.lineTo(x, base + 5 * Math.sin(x / 70 + seed));
  foot.lineTo(w + 10, depth + 4);
  foot.closePath();

  ctx.save();
  ctx.clip(face);
  ctx.fillStyle = MESA.face;
  ctx.fill(face);
  ctx.fillStyle = MESA.facet;
  ctx.fill(facet);
  ctx.fillStyle = MESA.baseFill;
  ctx.fill(foot);
  ctx.clip(facet);
  ctx.fillStyle = MESA.baseShade;
  ctx.fill(foot);
  ctx.restore();
  // Bold cracks running down from under the cap: two or three, more on a
  // long mesa.
  ctx.save();
  ctx.clip(face);
  const n = Math.max(2, Math.min(5, Math.round(w / 280)));
  for (let k = 0; k < n; k++) {
    const x = w * ((k + 0.5) / n) * 0.82 + w * 0.06 + r.range(-24, 24);
    const y = slab + shadow - 2;
    const len = r.range(44, 60);
    const s = r() < 0.5 ? -1 : 1;
    const pts = [[x, y], [x + s * 8, y + len * 0.35], [x - s * 3, y + len * 0.68], [x + s * 6, y + len]];
    stroke(ctx, pts, LINE.small);
    stroke(ctx, [pts[1], [pts[1][0] + s * 13, pts[1][1] + 11]], LINE.detail);
  }
  // The cap's shadow across the top of the face.
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(0, top, w, shadow + 6);
  ctx.restore();
  ink(ctx, face);

  // The cap rock: flat on top, its underside a row of shallow lumps.
  const R = 10;
  const cap = new Path2D();
  cap.moveTo(R, 0);
  cap.lineTo(w - R, 0);
  cap.quadraticCurveTo(w + 1, 0, w + 1, R);
  cap.quadraticCurveTo(w + 2, slab, w - R, slab);
  const lumps = Math.max(2, Math.round(w / 150));
  const step = (w - 2 * R) / lumps;
  for (let k = 0; k < lumps; k++) {
    const x0 = w - R - k * step;
    cap.quadraticCurveTo(x0 - step / 2, slab + r.range(5, 11), x0 - step, slab);
  }
  cap.quadraticCurveTo(-2, slab, -1, R);
  cap.quadraticCurveTo(-1, 0, R, 0);
  cap.closePath();
  cel(ctx, cap, { fill: C.silver, shade: C.ash, bounds: [0, 0, w, slab + 5], depth: 5 });
  ctx.save();
  ctx.clip(cap);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, w, tread);
  ctx.restore();
  stroke(ctx, [[1, tread], [w - 1, tread]], LINE.detail);
  ink(ctx, cap);

  // Two or three bold tufts of grass growing out of the top.
  const tufts = w < 300 ? [0.5] : w < 900 ? [0.24, 0.7] : [0.16, 0.5, 0.82];
  for (const u of tufts) tuft(ctx, Math.round(w * u + r.range(-20, 20)), tread - 1);
}

// A tuft of grass rooted at (x, y): four straight blades, silver inside
// one ink outline.
function tuft(ctx, x, y) {
  const p = new Path2D();
  for (const [a, len] of [[-0.75, 12], [-0.28, 18], [0.16, 21], [0.6, 13]]) {
    const ux = Math.sin(a);
    const uy = -Math.cos(a);
    p.moveTo(x - 3.2 + ux * 2, y);
    p.lineTo(x + ux * len, y + uy * len);
    p.lineTo(x + 3.2 + ux * 2, y);
    p.closePath();
  }
  inkBehind(ctx, p, LINE.detail);
  flat(ctx, p, C.silver, 0);
}

// A stump, its foot at (0, 0): a short silver log with a root flare and a
// paper end grain on top. Painted in a 40 x 40 box.
function paintStump(ctx) {
  const body = new Path2D();
  body.moveTo(-9, -25);
  body.lineTo(-9, -9);
  body.quadraticCurveTo(-10, -2, -15, 0);
  body.lineTo(15, 0);
  body.quadraticCurveTo(10, -2, 9, -9);
  body.lineTo(9, -25);
  body.closePath();
  cel(ctx, body, { fill: C.silver, shade: C.ash, bounds: [-15, -25, 30, 25], depth: 5 });
  ink(ctx, body, LINE.small);
  shapeCel(ctx, shape.oval(0, -25, 10, 4), { fill: C.paper, line: LINE.small });
  ctx.strokeStyle = C.ash;
  ctx.lineWidth = LINE.thin;
  ctx.beginPath();
  ctx.ellipse(0, -25, 4.5, 1.6, 0, 0, TAU);
  ctx.stroke();
}

// ---------------------------------------------------------------- boulders

// A fat round boulder that fills its box: a silver rock with a paper top to
// stand on, one shadow and one crack. One that can be smashed is split from
// top to bottom, the dark inside showing.
function block(ctx, b) {
  const v = Math.abs(Math.round(b.x / 10 + b.y)) % 3;
  stamp(ctx, `mtn:boulder:${b.w}:${b.h}:${b.breakable ? 1 : 0}:${v}`, b.w + 16, b.h + 16, 8, 8, b.x, b.y, (c) => paintBoulder(c, b.w, b.h, b.breakable, v));
}

function paintBoulder(ctx, w, h, cracked, v) {
  const r1 = Math.min(w, h) * 0.4; // top corners
  const r2 = 14; // bottom corners
  const bulge = [5, 7, 4][v];
  const body = new Path2D();
  body.moveTo(r1, 0);
  body.lineTo(w - r1, 0);
  body.quadraticCurveTo(w, 0, w + 1, r1);
  body.quadraticCurveTo(w + bulge, h * 0.6, w, h - r2);
  body.quadraticCurveTo(w, h, w - r2, h);
  body.lineTo(r2, h);
  body.quadraticCurveTo(0, h, 0, h - r2);
  body.quadraticCurveTo(-bulge, h * 0.55, -1, r1);
  body.quadraticCurveTo(0, 0, r1, 0);
  body.closePath();
  cel(ctx, body, { fill: C.silver, shade: C.ash, bounds: [0, 0, w, h], depth: Math.min(w, h) * 0.15 });
  const t = 12; // the paper top
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = C.paper;
  ctx.fillRect(-4, -4, w + 8, t + 4);
  stroke(ctx, [[0, t], [w, t]], LINE.detail);
  if (cracked) {
    // The split: a zigzag, widest in the middle. [x, y, half width]
    const pts = [[0.5, 0, 2], [0.42, 0.22, 5], [0.58, 0.42, 8], [0.42, 0.62, 8], [0.56, 0.82, 5], [0.47, 1, 2]].map(([u, k, hw]) => [w * u, h * k, hw]);
    flat(ctx, shape.poly([...pts.map(([x, y, hw]) => [x - hw, y]), ...pts.map(([x, y, hw]) => [x + hw, y]).reverse()]), C.ink, 0);
    stroke(ctx, [[w * 0.58, h * 0.42], [w * 0.78, h * 0.36], [w * 0.86, h * 0.46]], LINE.detail);
    stroke(ctx, [[w * 0.42, h * 0.62], [w * 0.22, h * 0.7]], LINE.detail);
  } else {
    const x = w * [0.64, 0.36, 0.7][v];
    const s = v === 1 ? -1 : 1;
    stroke(ctx, [[x, t], [x - s * 6, t + 13], [x + s * 4, t + 24], [x - s * 3, t + 34]], LINE.detail + 0.6);
    stroke(ctx, [[x - s * 6, t + 13], [x - s * 15, t + 19]], LINE.detail);
  }
  ctx.restore();
  ink(ctx, body);
}

// ---------------------------------------------------------------- crumbling slabs

// A slab of loose stone over the chasm, plainly not like a mesa: lighter,
// already split into chunks with dark gaps between them, and ragged
// underneath. Stood on, it shakes (the engine does that), the gaps open and
// pebbles drop out of it; then it falls. Drawn centred on x = 0, its top at
// y = 0.
const CRUMB = { tread: 9, deep: 28, face: tone(4.2), shade: tone(3.5), gap: 4 };

const crumbMemo = new Map();
function crumbParts(w) {
  let parts = crumbMemo.get(w);
  if (parts) return parts;
  const r = rng(w * 5 + 1);
  const n = w >= 210 ? 4 : 3;
  const g = CRUMB.gap / 2;
  const D = CRUMB.deep;
  // The cracks between the chunks, top to bottom, and the two rough ends.
  const cracks = [];
  for (let k = 1; k < n; k++) {
    const x = -w / 2 + w * (k / n + r.range(-0.04, 0.04));
    const s = k % 2 ? 1 : -1;
    cracks.push([[x, 0], [x + s * 5, D * 0.33], [x - s * 4, D * 0.66], [x + s * 2, D]]);
  }
  const end = [[-w / 2, 0], [-w / 2 - 1, D * 0.4], [-w / 2 + 2, D * 0.75], [-w / 2 + 6, D]];
  parts = [];
  for (let i = 0; i < n; i++) {
    const left = i ? cracks[i - 1].map(([x, y]) => [x + g, y]) : end;
    const right = i < n - 1 ? cracks[i].map(([x, y]) => [x - g, y]) : end.map(([x, y]) => [-x, y]);
    const lb = left[3][0];
    const rb = right[3][0];
    // A rough underside: one shallow notch.
    const under = [[rb + (lb - rb) * 0.4, D + r.range(1, 3)], [rb + (lb - rb) * 0.55, D - 1], [rb + (lb - rb) * 0.7, D + r.range(1, 3)]];
    const pts = [left[0], ...right, ...under, ...left.slice(1).reverse()];
    const xs = pts.map((p) => p[0]);
    const bounds = [Math.min(...xs), 0, Math.max(...xs) - Math.min(...xs), D + 5];
    parts.push({ pts, bounds, cx: bounds[0] + bounds[2] / 2 });
  }
  crumbMemo.set(w, parts);
  return parts;
}

function paintChunk(ctx, { pts, bounds }) {
  const p = shape.poly(pts);
  cel(ctx, p, { fill: CRUMB.face, shade: CRUMB.shade, bounds, depth: 5 });
  ctx.save();
  ctx.clip(p);
  ctx.fillStyle = C.paper;
  ctx.fillRect(bounds[0] - 2, -2, bounds[2] + 4, CRUMB.tread + 2);
  stroke(ctx, [[bounds[0], CRUMB.tread], [bounds[0] + bounds[2], CRUMB.tread]], LINE.detail);
  ctx.restore();
  ink(ctx, p);
}

function crumble(ctx, c, g) {
  const w = c.w;
  const parts = crumbParts(w);
  const t = c.t >= 0 ? c.t : -1;
  const delay = CONFIG.crumbleDelay;
  const go = t < 0 ? 0 : Math.min(1, t / delay); // 0 untouched .. 1 about to fall
  const fall = c.solid ? 0 : Math.max(0, t - delay);
  parts.forEach((part, i) => {
    const s = i - (parts.length - 1) / 2;
    const dx = t < 0 ? 0 : s * (1 + go * 2.5 + fall * 40);
    const dy = t < 0 ? 0 : (i % 2) * 2 * go + fall * fall * 200 * (i % 2 ? 1 : 0.5);
    const rot = t < 0 ? 0 : s * (0.015 * go + fall * 0.6);
    ctx.save();
    ctx.translate(part.cx + dx, 14 + dy);
    ctx.rotate(rot);
    const [bx, , bw, bh] = part.bounds;
    stamp(ctx, `mtn:crumble:${w}:${i}`, bw + 12, bh + 12, -bx + 6, 6, -part.cx, -14, (k) => paintChunk(k, part));
    ctx.restore();
  });
  if (t >= 0 && c.solid) {
    // Pebbles trickle out from underneath.
    for (let j = 0; j < 4; j++) {
      const t0 = 0.04 + j * 0.13;
      if (t < t0) continue;
      const k = t - t0;
      const px = (-0.36 + j * 0.24) * w + Math.sin(j * 7.1) * 8;
      const py = 26 + 0.5 * 1100 * k * k;
      const pr = 4.4 + (j % 2) * 1.4;
      shapeCel(ctx, shape.oval(px, py, pr, pr * 0.85), { fill: C.slate, line: LINE.detail });
    }
  }
}

// ---------------------------------------------------------------- rope swings

// The hook: a thick rope from a pine branch reaching in above the frame, and
// a big iron ring with a soft paper halo behind it that swells on the beat,
// so it reads at speed.
const HOOK = { knot: 108, ring: 21, hole: 10, halo: 34 };

function hook(ctx, k, g) {
  const { x, y } = k;
  const swung = g.hero?.swing?.hook === k;
  const sw = swung ? 0 : Math.sin(g.time * 1.5 + x) * 3;
  const rx = x + sw;
  stamp(ctx, "mtn:branch", 340, 130, 80, 96, x, HOOK.knot, paintBranch);
  if (!swung) {
    ctx.beginPath();
    ctx.arc(rx, y, HOOK.halo + (g.beat ?? 0) * 8, 0, TAU);
    ctx.fillStyle = alpha(C.paper, 0.85);
    ctx.fill();
    ctx.strokeStyle = C.silver;
    ctx.lineWidth = LINE.small;
    ctx.stroke();
  }
  rope(ctx, [[x, HOOK.knot], [x + sw * 0.5, (HOOK.knot + y) / 2], [rx, y - HOOK.ring + 2]], 7, { core: C.paper });
  shapeCel(ctx, shape.round(x - 8, HOOK.knot - 11, 16, 15, 5), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  const ring = new Path2D();
  ring.arc(rx, y, HOOK.ring, 0, TAU);
  ring.moveTo(rx + HOOK.hole, y);
  ring.arc(rx, y, HOOK.hole, 0, TAU, true);
  cel(ctx, ring, { fill: C.paper, shade: C.silver, bounds: [rx - HOOK.ring, y - HOOK.ring, HOOK.ring * 2, HOOK.ring * 2], depth: 5 });
  ink(ctx, ring, LINE.big);
}

// The branch a hook hangs from, coming down out of the top right of the
// frame: a fat crooked limb with a short twig and a spray of needles, in
// the quiet finish. Painted with the knot at the origin.
function paintBranch(ctx) {
  const parts = [
    [[[250, -76], [170, -42], [90, -15], [20, -2], [-34, 2], [-56, -8]], 18], // the limb
    [[[110, -20], [124, -40], [140, -48]], 9], // a twig
  ];
  // Needles: one spray of flat leaves at the twig's end.
  const spray = new Path2D();
  for (const [a, len] of [[-2.3, 24], [-1.7, 32], [-1.1, 30], [-0.5, 22]]) {
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    spray.moveTo(140 - uy * 5, -48 + ux * 5);
    spray.lineTo(140 + ux * len, -48 + uy * len);
    spray.lineTo(140 + uy * 5, -48 - ux * 5);
    spray.closePath();
  }
  for (const [pts, w] of parts) stroke(ctx, pts, w + QUIET.line * 2, QUIET.ink);
  inkBehind(ctx, spray, QUIET.line, QUIET.ink);
  for (const [pts, w] of parts) {
    stroke(ctx, pts, w, QUIET.woodShade);
    ctx.save();
    ctx.translate(-1, -2.5);
    stroke(ctx, pts, w - 5, QUIET.wood);
    ctx.restore();
  }
  flat(ctx, spray, QUIET.dark, 0.5);
}

// ---------------------------------------------------------------- hoist lift

// A mine hoist: a chunky plank deck hung on two ropes that run up into one
// pulley at the top of the frame. The pulley turns as the deck rides.
const LIFT = { slab: 26, tread: 10, band: 12, pulley: 17, top: 96 };

function lift(ctx, l) {
  const { x, y, w } = l;
  const cx = x + w / 2;
  const ends = [x + 18, x + w - 18];
  rope(ctx, [[cx - 11, LIFT.top + 4], [ends[0], y - 8]], 4.5);
  rope(ctx, [[cx + 11, LIFT.top + 4], [ends[1], y - 8]], 4.5);
  // The pulley's strap up out of the frame, then the wheel.
  shapeCel(ctx, shape.rect(cx - 5, -20, 10, LIFT.top + 20), { fill: C.slate, line: LINE.small });
  ctx.save();
  ctx.translate(cx, LIFT.top);
  ctx.rotate(y / LIFT.pulley);
  stamp(ctx, "mtn:pulley", 48, 48, 24, 24, 0, 0, paintPulley);
  ctx.restore();
  stamp(ctx, `mtn:lift:${w}`, w + 12, LIFT.slab + LIFT.band + 26, 6, 14, x, y, (c) => paintLiftDeck(c, w));
}

// A pulley wheel centred on the origin: an ink rim, a paper face, three
// spokes and a hub.
function paintPulley(ctx) {
  const R = LIFT.pulley;
  dot(ctx, 0, 0, R + 2);
  dot(ctx, 0, 0, R - 4, C.paper);
  for (let k = 0; k < 3; k++) {
    const a = (k * TAU) / 3;
    stroke(ctx, [[0, 0], [Math.cos(a) * (R - 4), Math.sin(a) * (R - 4)]], 4);
  }
  dot(ctx, 0, 0, 5.5, C.silver);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.thin;
  ctx.stroke();
}

// The deck, its top left corner at the origin: a paper tread on a silver
// plank inside one ink outline, a flat dark band under it, and the two rope
// shackles on top.
function paintLiftDeck(ctx, w) {
  const r = rng(w * 3);
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(10, LIFT.slab - 3, w - 20, LIFT.band + 3);
  const deck = shape.round(0, 0, w, LIFT.slab, 6);
  cel(ctx, deck, { fill: C.silver, shade: C.ash, depth: 5 });
  ctx.save();
  ctx.clip(deck);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, w, LIFT.tread);
  ctx.restore();
  stroke(ctx, [[1, LIFT.tread], [w - 1, LIFT.tread]], LINE.detail);
  for (let x = r.range(48, 70); x < w - 36; x += r.range(52, 70)) stroke(ctx, [[x, LIFT.tread], [x, LIFT.slab]], LINE.detail);
  ink(ctx, deck);
  for (const sx of [18, w - 18]) shapeCel(ctx, shape.oval(sx, -6, 6.5, 7.5), { fill: C.paper, shade: C.silver, depth: 2.5, line: LINE.small });
}

// ---------------------------------------------------------------- shelf and bar

// A shelf for an upper route: a split log hung on two pale ropes, lashed
// where they hold it. Its flat top is a paper tread.
const SHELF = { tread: 8, band: 9, inset: 24 };

function shelf(ctx, s) {
  const { x, y, w } = s;
  const h = s.h ?? 18;
  const inset = Math.min(SHELF.inset, w * 0.2);
  for (const rx of [x + inset, x + w - inset]) rope(ctx, [[rx, -20], [rx, y - 4]], 3.2, { casing: C.slate });
  stamp(ctx, `mtn:shelf:${w}:${h}`, w + 16, h + SHELF.band + 28, 8, 14, x, y, (c) => paintShelf(c, w, h, inset));
}

function paintShelf(ctx, w, h, inset) {
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(12, h - 3, w - 24, SHELF.band + 3);
  const log = shape.round(0, 0, w, h, h / 2);
  cel(ctx, log, { fill: C.silver, shade: C.ash, depth: 4 });
  ctx.save();
  ctx.clip(log);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, w, SHELF.tread);
  ctx.restore();
  stroke(ctx, [[h / 2, SHELF.tread], [w - h / 2, SHELF.tread]], LINE.detail);
  ink(ctx, log);
  // The cut ends of the log.
  for (const ex of [h * 0.5, w - h * 0.5]) {
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.thin;
    ctx.beginPath();
    ctx.ellipse(ex, h / 2 + 1, 3.2, 4.4, 0, 0, TAU);
    ctx.stroke();
  }
  // The lashings: a fat turn of line round the log under each rope.
  for (const sx of [inset, w - inset]) rope(ctx, [[sx - 2, -6], [sx + 2, h * 0.5], [sx - 1, h + 6]], 5.5, { core: C.paper });
}

// A bar to slide under: a heavy dark log slung from one chain on a short
// bridle, a row of fat paper icicles along its underside. The icicles' tips
// are the bar's bottom edge, and nothing about it is flat and pale on top:
// you cannot stand on it.
const BAR = { log: 40, teeth: 24, pitch: 24, links: 10, lap: 6, bridle: 36 };

function bar(ctx, b, g) {
  const { x, y, w } = b;
  const top = y - BAR.teeth - BAR.log; // the log's top
  const cx = x + w / 2;
  const ring = top - BAR.bridle;
  const run = BAR.pitch * BAR.links;
  const chain = cached("mtn:bar:chain", 24, run + BAR.lap * 2, paintChain);
  for (let cy = ring - 4; cy > -20 - BAR.lap; cy -= run) ctx.drawImage(chain.canvas, cx - 12, cy - run - BAR.lap, chain.w, chain.h);
  const leg = Math.min(20, w * 0.22);
  stroke(ctx, [[x + leg, top + 8], [cx, ring], [x + w - leg, top + 8]], LINE.prop);
  shapeCel(ctx, shape.oval(cx, ring, 7.5), { fill: C.paper, line: LINE.small });
  // It swells a little on the beat; the tips stay where they are.
  const k = 1 + (g?.beat ?? 0) * 0.05;
  ctx.save();
  ctx.translate(cx, y);
  ctx.scale(1 / Math.sqrt(k), k);
  stamp(ctx, `mtn:bar:${w}`, w + 16, BAR.log + BAR.teeth + 14, 8, BAR.log + BAR.teeth + 8, -w / 2, 0, (c) => paintBar(c, w, leg));
  ctx.restore();
}

// A length of heavy chain: rings, each with a side-on link hanging in it.
function paintChain(ctx) {
  const cx = 12;
  const links = new Path2D();
  for (let i = -1; i < BAR.links; i++) {
    const y0 = BAR.lap + i * BAR.pitch;
    if (i >= 0) {
      links.moveTo(cx + 4.6, y0 + 10);
      links.ellipse(cx, y0 + 10, 4.6, 7.2, 0, 0, TAU);
    }
    links.moveTo(cx, y0 + 17);
    links.lineTo(cx, y0 + BAR.pitch + 3);
  }
  ink(ctx, links, 4.6);
}

// The log and its icicles, with the bar's bottom left corner at the origin.
function paintBar(ctx, w, leg) {
  const top = -(BAR.log + BAR.teeth);
  const under = top + BAR.log; // the log's underside
  const n = w < 70 ? 2 : 2 * Math.round(w / 48) + 1; // odd, so it starts and ends on a long one
  const step = w / n;
  for (let i = 0; i < n; i++) {
    const cx = step * (i + 0.5);
    const hw = step * 0.46;
    const tipY = i % 2 ? -9 : -2.5;
    const ice = new Path2D();
    ice.moveTo(cx - hw, under - 6);
    ice.quadraticCurveTo(cx - hw * 0.35, tipY - 10, cx, tipY);
    ice.quadraticCurveTo(cx + hw * 0.35, tipY - 10, cx + hw, under - 6);
    ice.closePath();
    cel(ctx, ice, { fill: C.paper, shade: C.silver, bounds: [cx - hw, under - 6, hw * 2, tipY - under + 6], depth: 3 });
    ink(ctx, ice, LINE.small);
  }
  const log = shape.round(0, top, w, BAR.log, 14);
  cel(ctx, log, { fill: C.charcoal, light: C.slate, depth: 8, gap: 4 });
  // The two iron bands the bridle holds it by.
  ctx.save();
  ctx.clip(log);
  ctx.fillStyle = C.ink;
  for (const bx of [leg, w - leg]) ctx.fillRect(bx - 4, top, 8, BAR.log);
  ctx.restore();
  ink(ctx, log, LINE.big);
}

// ---------------------------------------------------------------- dressing

// The quiet finish for tall dressing (the same as the docks': see
// entities/deco.js). The hero passes in front of these every few seconds, so
// they are never as strong as he is: a 3 px charcoal line, mid-grey wood,
// silver trim, slate for the darkest mass, nothing dark at his head height.
const QUIET = { line: LINE.small, ink: C.charcoal, wood: tone(3.5), woodShade: tone(2.9), trim: C.silver, trimShade: tone(3.3), dark: C.slate };

function quiet(ctx, path, fill = QUIET.wood, depth = 5) {
  const shade = fill === QUIET.wood ? QUIET.woodShade : fill === QUIET.trim ? QUIET.trimShade : fill;
  shapeCel(ctx, path, { fill, shade, depth, line: QUIET.line, outline: QUIET.ink });
}

// A pine beside the trail: three round-skirted tiers on a stub of trunk.
function decoPine(ctx, d) {
  stamp(ctx, "mtn:deco:pine", 130, 170, 65, 164, d.x, d.y, paintPine);
}

function paintPine(ctx) {
  const trunk = shape.rect(-7, -26, 14, 27);
  const tree = new Path2D();
  for (const [tb, tt, hw] of [[-24, -96, 50], [-58, -126, 40], [-92, -154, 29]]) {
    tree.moveTo(-hw, tb);
    tree.quadraticCurveTo(-hw * 0.32, tb - (tb - tt) * 0.45, 0, tt);
    tree.quadraticCurveTo(hw * 0.32, tb - (tb - tt) * 0.45, hw, tb);
    tree.quadraticCurveTo(0, tb + 10, -hw, tb);
    tree.closePath();
  }
  inkBehind(ctx, trunk, QUIET.line, QUIET.ink);
  inkBehind(ctx, tree, QUIET.line, QUIET.ink);
  ctx.fillStyle = QUIET.dark;
  ctx.fill(trunk);
  ctx.fillStyle = QUIET.wood;
  ctx.fill(tree);
  ctx.save();
  ctx.clip(tree);
  ctx.fillStyle = QUIET.woodShade;
  ctx.fillRect(4, -160, 60, 160);
  ctx.restore();
}

// A trail sign: an arrow board on a post, with a little mountain painted on
// it instead of words.
function decoSign(ctx, d) {
  stamp(ctx, "mtn:deco:sign", 130, 120, 60, 112, d.x, d.y, paintSign);
}

function paintSign(ctx) {
  quiet(ctx, shape.rect(-6, -100, 12, 100));
  const board = shape.poly([[-48, -96], [30, -96], [50, -78], [30, -60], [-48, -60]]);
  quiet(ctx, board, QUIET.trim, 5);
  flat(ctx, shape.poly([[-30, -67], [-12, -88], [6, -67]]), QUIET.dark, 1);
  flat(ctx, shape.poly([[-6, -67], [8, -82], [22, -67]]), QUIET.trimShade, 1);
  flat(ctx, shape.poly([[-18.5, -80.5], [-12, -88], [-5.5, -80.5], [-9, -78], [-12, -81], [-15, -78]]), C.paper, 0.6);
  dot(ctx, -40, -78, 2.2, QUIET.ink);
}

// A miner's lantern on a post with a bracket arm. The lantern swings.
function decoLantern(ctx, d, g) {
  stamp(ctx, "mtn:deco:lampost", 100, 150, 26, 144, d.x, d.y, paintLampPost);
  ctx.save();
  ctx.translate(d.x + 38, d.y - 124);
  ctx.rotate(Math.sin(g.time * 1.8 + d.x) * 0.1);
  stamp(ctx, "mtn:deco:lantern", 40, 64, 20, 4, 0, 0, paintLantern);
  ctx.restore();
}

function paintLampPost(ctx) {
  const parts = [shape.rect(-7, -132, 14, 132), shape.round(-10, -136, 58, 10, 4), shape.poly([[4, -100], [4, -110], [28, -130], [38, -130]]), shape.round(-13, -10, 26, 10, 3)];
  for (const p of parts) inkBehind(ctx, p, QUIET.line, QUIET.ink);
  for (const p of parts) cel(ctx, p, { fill: QUIET.wood, shade: QUIET.woodShade, depth: 4 });
}

// The lantern: a slate hood and base round a silver glass with one paper
// glint, hanging from (0, 0).
function paintLantern(ctx) {
  ctx.strokeStyle = QUIET.ink;
  ctx.lineWidth = QUIET.line;
  ctx.beginPath();
  ctx.arc(0, 9, 7, Math.PI, 0);
  ctx.stroke();
  const glass = shape.round(-10, 17, 20, 30, 7);
  cel(ctx, glass, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 5 });
  stroke(ctx, [[-8, 32], [8, 32]], LINE.thin, QUIET.ink);
  stroke(ctx, [[-5.5, 21], [-6, 28]], LINE.small, C.paper);
  ink(ctx, glass, QUIET.line, QUIET.ink);
  for (const p of [shape.poly([[-12, 18], [-6, 9], [6, 9], [12, 18]]), shape.rect(-11, 46, 22, 6)]) {
    flat(ctx, p, QUIET.dark, 0);
    ink(ctx, p, QUIET.line, QUIET.ink);
  }
}

// A cairn: four flat stones stacked up, smallest on top.
function decoCairn(ctx, d) {
  stamp(ctx, "mtn:deco:cairn", 80, 70, 40, 64, d.x, d.y, paintCairn);
}

function paintCairn(ctx) {
  for (const [x, y, rx, ry] of [[0, -9, 28, 9], [3, -25, 21, 8], [-1, -39, 15, 7], [2, -51, 9.5, 6]]) {
    quiet(ctx, shape.oval(x, y, rx, ry), QUIET.trim, 3.5);
  }
}

// A pile of firewood seen end on.
function decoLogs(ctx, d) {
  stamp(ctx, "mtn:deco:logs", 150, 120, 75, 112, d.x, d.y, paintLogs);
}

function paintLogs(ctx) {
  for (const [x, y] of [[-36, -17], [0, -17], [36, -17], [-18, -48], [18, -48], [0, -79]]) {
    const end = shape.oval(x, y, 17, 16);
    quiet(ctx, end, QUIET.trim, 4);
    ctx.strokeStyle = QUIET.trimShade;
    ctx.lineWidth = LINE.thin;
    ctx.beginPath();
    ctx.ellipse(x - 1, y - 1, 7.5, 7, 0, 0, TAU);
    ctx.stroke();
  }
}

// The miner's shack at the landing, in the quiet finish: a silver wall, a
// wooden door, a slate window, and a slate gable roof with a cap of snow.
// Painted in a 300 x 280 box, the wall's left foot at (30, 272).
function decoShack(ctx, d) {
  stamp(ctx, "mtn:deco:shack", 300, 280, 30, 272, d.x + 10, d.y, paintShack);
}

function paintShack(ctx) {
  const w = 210;
  const h = 150;
  quiet(ctx, shape.rect(150, -h - 92, 18, 70), QUIET.dark); // the stovepipe, behind the roof
  quiet(ctx, shape.round(144, -h - 100, 30, 11, 3), QUIET.dark);
  quiet(ctx, shape.poly([[-3, 0], [3, -h], [w - 3, -h], [w + 3, 0]]), QUIET.trim, 10);
  quiet(ctx, shape.rect(24, -104, 54, 104), QUIET.wood, 6);
  stroke(ctx, [[26, -80], [76, -80], [26, -26], [76, -26]], LINE.detail, QUIET.ink);
  dot(ctx, 67, -54, 3.4, QUIET.ink);
  const pane = shape.round(116, -114, 58, 46, 4);
  quiet(ctx, pane, QUIET.dark);
  ctx.save();
  ctx.clip(pane);
  stroke(ctx, [[145, -116], [145, -66]], 5, QUIET.trim);
  stroke(ctx, [[114, -91], [176, -91]], 5, QUIET.trim);
  ctx.restore();
  quiet(ctx, shape.round(109, -70, 72, 10, 3.5), QUIET.trim, 3);
  // The roof, and the snow lying on its top: a cap with a hem of round drips.
  const roof = shape.poly([[-22, -h + 2], [w / 2, -h - 72], [w + 22, -h + 2]]);
  quiet(ctx, roof, QUIET.dark);
  const snow = new Path2D();
  snow.rect(-30, -h - 90, w + 60, 58);
  for (const [cx, r] of [[62, 11], [96, 8], [126, 12], [156, 9]]) {
    snow.moveTo(cx + r, -h - 33);
    snow.arc(cx, -h - 33, r, 0, Math.PI);
  }
  ctx.save();
  ctx.clip(roof);
  ctx.fillStyle = C.paper;
  ctx.fill(snow);
  ink(ctx, snow, QUIET.line, QUIET.ink);
  ctx.restore();
  ink(ctx, roof, QUIET.line, QUIET.ink);
}

// The crow: perched, it is the shared playfield crow; in the air the game
// flies it off into the backdrop (see entities/deco.js).
function decoCrow(ctx, d, g) {
  crow(ctx, d.x, d.y, g.time, d.fly, d.gx, d.gy);
}

// ---------------------------------------------------------------- the runaway mine cart

// Cart coordinates, like every chaser's: x = 0 at the front, y = 0 at the
// waterline, so the ledges the hero runs on are at y = -80. In the last 30
// px before the front nothing rises above that line, and nothing dark stands
// at the hero's head height near the front, so the cart never hides his
// footing or swallows his head when the Captain is close.
const CART = {
  rail: -20, // top of the rail
  wheel: 22, // wheel radius
  rim: -152, // the ore tub's rim: the Captain is seen over it
  post: 140, // trestle post spacing
  stack: [-268, -244], // the top of the smokestack
};

class MineCart extends Chaser {
  smokeOrigins() {
    return [CART.stack];
  }

  paint(ctx, g) {
    const t = g.time;
    // The track: one rail on timber posts that stand still in the world.
    const off = ((((g.camX ?? 0) + this.bow) % CART.post) + CART.post) % CART.post;
    for (let x = -off; x > -this.bow - 60; x -= CART.post) {
      shapeCel(ctx, shape.rect(x - 8, CART.rail + 6, 16, 140), { fill: C.silver, shade: C.ash, depth: 5 });
    }
    shapeCel(ctx, shape.round(-this.bow - 40, CART.rail, this.bow + 46, 9, 4), { fill: C.charcoal, light: C.slate, depth: 3 });

    stamp(ctx, "mtn:cart", 380, 260, 340, 270, 0, 0, paintCart);
    // The Captain rides in the tub; its rim hides him below the shoulders.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-260, -320, 260, 320 + CART.rim);
    ctx.clip();
    captain(ctx, -150, CART.rim - 4, t * ((g.bpm ?? 120) / 120), 1.12, { rim: C.paper });
    ctx.restore();
    shapeCel(ctx, shape.round(-246, CART.rim - 14, 208, 16, 7), { fill: C.paper, shade: C.silver, depth: 4, line: LINE.big });

    for (const wx of [-280, -196, -92]) wheel(ctx, wx, CART.rail - CART.wheel, CART.wheel, this.wheel);

    // Sparks fly back off the front wheel.
    for (let i = 0; i < 3; i++) {
      const k = (t * 2.6 + i / 3) % 1;
      const x = -92 - 18 - k * 46;
      const y = CART.rail - 4 - Math.sin(k * Math.PI) * (12 + i * 6);
      const pts = [];
      for (let j = 0; j < 8; j++) {
        const r = (3.5 + 6 * (1 - k)) * (j % 2 ? 0.4 : 1);
        pts.push([x + Math.cos((j * TAU) / 8) * r, y + Math.sin((j * TAU) / 8) * r]);
      }
      shapeCel(ctx, shape.poly(pts), { fill: C.paper, line: LINE.thin });
    }

    if (this.tootT > 0) {
      // The whistle: three rings of noise round the boiler's top.
      const k = 1 - this.tootT / 0.7;
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = LINE.small;
      ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(-300, -186, 22 + i * 11 + k * 22, -2.7, -1.6);
        ctx.stroke();
      }
    }
  }
}

// A chunky spoked wheel: an ink tyre, a charcoal disc, six paper spokes and
// a paper hub.
function wheel(ctx, x, y, r, spin) {
  dot(ctx, x, y, r);
  dot(ctx, x, y, r - 5, C.charcoal);
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = spin + (k * Math.PI) / 3;
    const dx = Math.cos(a) * (r - 7);
    const dy = Math.sin(a) * (r - 7);
    ctx.moveTo(x - dx, y - dy);
    ctx.lineTo(x + dx, y + dy);
  }
  ctx.stroke();
  dot(ctx, x, y, 6.5, C.paper);
  dot(ctx, x, y, 2.6);
}

// The cart's still parts, its front at the origin: the chassis, a squat
// boiler with a tall flared stack at the back, the ore tub the Captain rides
// in, and a striped buffer beam low at the front.
function paintCart(ctx) {
  // Chassis.
  shapeCel(ctx, shape.round(-316, -64, 286, 18, 6), { fill: C.charcoal, light: C.slate, depth: 4, line: LINE.big });
  // The stack: a slim pipe and a flared crown, ink with a paper band.
  const [sx, sy] = CART.stack;
  const pipe = shape.rect(sx - 9, sy + 26, 18, 80);
  const crown = shape.poly([[sx - 10, sy + 28], [sx - 22, sy + 2], [sx + 22, sy + 2], [sx + 10, sy + 28]]);
  inkBehind(ctx, pipe, LINE.prop);
  inkBehind(ctx, crown, LINE.prop);
  ctx.fillStyle = C.ink;
  ctx.fill(pipe);
  ctx.fill(crown);
  shapeCel(ctx, shape.round(sx - 25, sy - 4, 50, 9, 4), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.prop });
  // Boiler: an upright drum with two paper hoops and a whistle on top.
  shapeCel(ctx, shape.round(-302, -182, 22, 12, 4), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  const boiler = shape.round(-308, -172, 78, 112, 16);
  cel(ctx, boiler, { fill: C.charcoal, light: C.slate, depth: 10, gap: 5 });
  ctx.save();
  ctx.clip(boiler);
  ctx.fillStyle = C.paper;
  for (const y of [-148, -96]) ctx.fillRect(-312, y, 86, 8);
  ctx.restore();
  ink(ctx, boiler, LINE.big);
  // The ore tub: wider at the top, two dark straps and a row of rivets.
  const tub = shape.poly([[-238, CART.rim], [-46, CART.rim], [-62, -58], [-222, -58]]);
  cel(ctx, tub, { fill: C.silver, shade: C.ash, depth: 12 });
  ctx.save();
  ctx.clip(tub);
  ctx.fillStyle = C.charcoal;
  for (const x of [-186, -98]) ctx.fillRect(x - 6, CART.rim, 12, 100);
  for (const x of [-186, -98]) for (const y of [-128, -84]) dot(ctx, x, y, 2.6, C.paper);
  ctx.restore();
  ink(ctx, tub, LINE.big);
  // Buffer beam with two stripes.
  const beam = shape.round(-54, -76, 52, 22, 8);
  cel(ctx, beam, { fill: C.paper, shade: C.silver, depth: 4 });
  ctx.save();
  ctx.clip(beam);
  ctx.fillStyle = C.ink;
  for (const x of [-40, -20]) ctx.fill(shape.poly([[x, -54], [x + 9, -54], [x + 21, -76], [x + 12, -76]]));
  ctx.restore();
  ink(ctx, beam, LINE.big);
}

registerChaser("minecart", MineCart);

export default {
  id: "mountains",
  name: "Switchback Mountains",
  decoKinds: ["pine", "sign", "lantern", "cairn"],
  perch: "crow",
  landingSign: "THE MOUNTAIN PASS",
  fall: { fx: "dust", text: "WHOOPS!" },
  chaser: "minecart",
  drawBackground,
  drawForeground,
  skins: { ledge, block, crumble, hook, lift, shelf, bar },
  decos: {
    pine: decoPine,
    sign: decoSign,
    lantern: decoLantern,
    cairn: decoCairn,
    stack: decoLogs,
    shed: decoShack,
    crow: decoCrow,
  },
};
