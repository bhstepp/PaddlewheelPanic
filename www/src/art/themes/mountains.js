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
// The sun sits in the gap between the HUD's distance and Captain pills, and
// high enough that its disc never touches a snowcap sliding under it (the
// tallest tip is at y 194).
const SUN = { x: 822, y: 116, r: 48 };
const CLOUD_BELLY = tone(3.95);
const PEAKS = { w: 3000, top: 120, base: 330, parallax: 0.04, fill: tone(4.1), shade: tone(3.86) };
const RIDGES = [
  // top: layer y on screen; crest: the ridge line in the layer; terms: its roll.
  { w: 3400, top: 300, crest: 64, parallax: 0.1, fill: tone(3.78), tree: [tone(3.56), tone(3.36)], treeH: [28, 44], gap: [120, 260], terms: [[20, 2, 0.4], [11, 5, 1.9], [5, 9, 0.7]], seed: 5 },
  { w: 3600, top: 380, crest: 54, parallax: 0.2, fill: tone(3.26), tree: [tone(3.3), tone(3.1)], treeH: [42, 66], gap: [230, 420], terms: [[16, 3, 2.2], [9, 7, 0.3], [4, 13, 1.1]], seed: 9 },
];
// The landmarks on the near ridge, lit and shade: as pale as the River's
// water tower, so they are there only when looked for.
const MARK = [tone(3.78), tone(3.55)];
const MIST_W = 1600;
const MIST = [
  // top: where the band's lobes sit; lobe: [spacing, height]. The first
  // lifts the playfield off the ridges; below it the chasm drops away into
  // the dark, the frame's anchor (as the River's near water is): the gaps
  // between the mesas are a full step darker than their faces, so a pit
  // reads as a drop even at a squint. The last band is the chasm floor: it
  // is drawn in front of the playfield (front: true), below anything that
  // is played on, so the mesas' feet and anything that falls sink into it.
  { top: 488, parallax: 0.3, fill: tone(4.3), lobe: [150, 16], seed: 2 },
  { top: 560, parallax: 0.55, fill: tone(3.1), lobe: [190, 18], seed: 4 },
  { top: 604, parallax: 0.8, fill: tone(2.2), lobe: [230, 22], seed: 6 },
  { top: 672, parallax: 1.05, fill: tone(1.2), lobe: [260, 24], seed: 8, front: true },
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

// Each peak on the layer: centre x, height, left and right half-width, how
// far its tip leans (px), and where its snowcap's hem starts on the left and
// right flank (0 foot .. 1 tip). Two lean, the one at 1010 has a twin
// summit beside it, and the caps hang to different depths.
const PEAK_LIST = [
  [270, 236, 250, 270, 0, 0.62, 0.68],
  [660, 176, 220, 236, -34, 0.6, 0.66],
  [1010, 256, 286, 300, 0, 0.7, 0.72],
  [1118, 214, 190, 250, 14, 0.64, 0.7],
  [1500, 204, 256, 244, 0, 0.58, 0.64],
  [1860, 246, 262, 296, 38, 0.66, 0.71],
  [2250, 184, 236, 228, 0, 0.64, 0.6],
  [2630, 250, 292, 270, 0, 0.68, 0.72],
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
function peak(ctx, base, x, h, lw, rw, lean, c0, c1) {
  // A point on the left (side -1) or right (side 1) flank, u = 0 at the
  // foot to 1 at the tip. A leaning peak's flanks bend toward its tip.
  const at = (side, u) => [x + lean * u ** 1.6 + side * (side < 0 ? lw : rw) * (1 - u), base - h * u ** 1.25];
  const tip = 0.92;
  const tx = x + lean; // the tip
  const trace = (p, u0, u1) => {
    for (let u = u0; u < tip; u += 0.04) p.lineTo(...at(-1, u));
    p.lineTo(...at(-1, tip));
    p.quadraticCurveTo(tx + (rw - lw) * 0.02, base - h - 4, ...at(1, tip));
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
  flat(ctx, shape.poly([[tx, base - h - 10], [tx + rw * 0.07 - lean * 0.4, base - h * 0.55], [x + rw * 0.24, base + 10], [x + rw + 10, base + 10], [x + rw + 10, base - h - 10]]), PEAKS.shade, 0);
  ctx.restore();
  // The snowcap, its hem hanging in rounded drips.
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
// from the light one step darker. `rim`, if given, is a lit edge along the
// upper left of each tier (for the dark foreground firs on the dark chasm).
function fir(ctx, x, base, h, [fill, shade], rim = null) {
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
  if (rim) {
    // Each tier's left edge, from its foot up to where the tier above
    // covers it (or to the tip on the top tier).
    ctx.strokeStyle = rim;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const tb = base - h * (0.12 + i * 0.23);
      const tw = h * (0.32 - i * 0.07);
      const tt = base - h * (0.52 + i * 0.24);
      const stop = i < 2 ? base - h * (0.12 + (i + 1) * 0.23) : tt;
      const u = (tb - stop) / (tb - tt);
      ctx.moveTo(x - tw, tb);
      ctx.lineTo(x - tw * (1 - u), stop);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// The landmarks of the near ridge, one every few screens: [x on the layer, kind].
const MARKS = [[520, "trestle"], [1420, "tank"], [2330, "trestle"], [3200, "tank"]];
const TRESTLE = { half: 112, dip: 52, bay: 56, sag: 6 }; // half its length, how deep the gully under it is, its bents' spacing and how much its deck sags between them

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

// A short old mine trestle across a gully, as a two-tone silhouette: splayed
// legs tapering up to a deck that sags a little between them, each leg lit
// on the side toward the light.
function trestle(ctx, x, deck, crest) {
  const [lit, dark] = MARK;
  const { half, bay, sag } = TRESTLE;
  const x0 = x - half;
  const x1 = x + half;
  const bents = [];
  for (let bx = x0 + 30; bx < x1 - 20; bx += bay) bents.push(bx);
  for (const bx of bents) {
    const foot = crest(bx) + 10;
    ctx.fillStyle = lit;
    ctx.fill(shape.poly([[bx - 8, deck], [bx - 2, deck], [bx - 10, foot], [bx - 21, foot]]));
    ctx.fillStyle = dark;
    ctx.fill(shape.poly([[bx + 2, deck], [bx + 8, deck], [bx + 21, foot], [bx + 10, foot]]));
  }
  // The deck: its top runs through the bents and dips between them.
  const stops = [x0 - 24, ...bents, x1 + 24];
  const top = new Path2D();
  top.moveTo(stops[0], deck - 8);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    top.quadraticCurveTo((a + b) / 2, deck - 8 + sag * 2 * (i > 1 && i < stops.length - 1 ? 1 : 0.4), b, deck - 8);
  }
  for (let i = stops.length - 1; i > 0; i--) {
    const a = stops[i];
    const b = stops[i - 1];
    top.quadraticCurveTo((a + b) / 2, deck + 2 + sag * 2 * (i > 1 && i < stops.length - 1 ? 1 : 0.4), b, deck + 2);
  }
  top.closePath();
  ctx.fillStyle = dark;
  ctx.fill(top);
  ctx.save();
  ctx.translate(0, -4);
  ctx.clip(top);
  ctx.translate(0, 4);
  ctx.fillStyle = lit;
  ctx.fill(top);
  ctx.restore();
}

// A water tank on stilts, as a two-tone silhouette: a round-cornered tub,
// its far side in shadow, on four tapering legs, under a cone roof.
function tank(ctx, x, base) {
  const [lit, dark] = MARK;
  ctx.fillStyle = dark;
  for (const [t, b, wt, wb] of [[-24, -34, 6, 9], [10, 18, 6, 9]]) {
    ctx.fill(shape.poly([[x + t, base - 66], [x + t + wt, base - 66], [x + b + wb, base], [x + b, base]]));
  }
  ctx.fillStyle = lit;
  for (const [t, b, wt, wb] of [[-12, -16, 5, 8], [18, 28, 5, 8]]) {
    ctx.fill(shape.poly([[x + t, base - 66], [x + t + wt, base - 66], [x + b + wb, base], [x + b, base]]));
  }
  const tub = shape.round(x - 34, base - 118, 68, 54, 14);
  ctx.fillStyle = lit;
  ctx.fill(tub);
  ctx.save();
  ctx.clip(tub);
  ctx.fillStyle = dark;
  ctx.fillRect(x + 14, base - 120, 30, 60);
  ctx.restore();
  flat(ctx, shape.poly([[x - 41, base - 114], [x - 2, base - 146], [x + 41, base - 114]]), dark, 2.5);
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
    fir(lay.ctx, x, lay.h + 70, r.range(130, 150), [C.charcoal, C.ink], C.ash);
    if (r() < 0.7) fir(lay.ctx, x + r.range(60, 78), lay.h + 70, r.range(96, 110), [C.charcoal, C.ink], C.ash);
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
  MIST.forEach((M, i) => M.front || tile(ctx, L.mist[i], camX * M.parallax, M.top - L.mist[i].lip));
}

export function drawForeground(ctx, camX, g) {
  if (!L) paintAll();
  readGrid(ctx);
  MIST.forEach((M, i) => M.front && tile(ctx, L.mist[i], camX * M.parallax, M.top - L.mist[i].lip));
  tile(ctx, L.front, camX * FRONT.parallax, FRONT.top);
}

// ---------------------------------------------------------------- the mesas

// A mesa: a cap rock you run on (a paper tread on a silver slab), standing
// out a little over the rock face below it and casting a flat dark band on
// it; a silver face, a step darker than the cap, with one shadow facet and
// one or two bold cracks; a darker base whose top edge slants up toward the
// facet. Small stumps stand at both ends, where the crows perch, each with
// a round clump of grass at its foot.
const MESA = {
  slab: 26, // the cap rock; its top is the surface
  tread: 11, // the paper strip on top
  shadow: 12, // the dark band the cap casts on the face
  inset: 7, // how far the face stands back from the cap's ends
  base: 104, // where the darker base starts at the left end, below the top
  rise: 26, // how much higher it starts at the facet
  face: tone(3.88),
  facet: tone(3.1),
  baseFill: tone(2.45), // a little lighter than the chasm behind it: the rock goes down into the dark
  baseShade: tone(2.05),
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
  const { slab, tread, shadow, inset } = MESA;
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
  const fx = rr - fw * 0.62; // where the facet's edge bends
  const facet = shape.poly([[rr - fw, top], [fx, top + 60], [rr - fw * 0.5, depth + 4], [w + 20, depth + 4], [w + 20, top]]);
  // The darker base. Its top edge is a few long straight runs that climb
  // from the left end toward the facet, where it steps up to meet the
  // facet's edge: rock strata, not a waterline.
  const climb = (x) => MESA.base - MESA.rise * Math.min(1, Math.max(0, (x + 10) / (fx + 10)));
  const foot = new Path2D();
  foot.moveTo(-10, depth + 4);
  foot.lineTo(-10, climb(-10));
  const kinks = Math.max(1, Math.round(fx / 300));
  for (let k = 1; k < kinks; k++) {
    const x = -10 + ((fx + 10) * k) / kinks;
    foot.lineTo(x, climb(x) + (k % 2 ? -5 : 4));
  }
  foot.lineTo(fx, climb(fx));
  foot.lineTo(w + 10, climb(fx) - 12);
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
  // One or two bold cracks running down from under the cap, never evenly
  // spaced: one out of the corner of the shadow facet, and on a mesa of 500
  // px or more a longer one in the lit face, about a quarter of the way in.
  // Each is one 4 px stroke that ends in a thin fork; only the long one
  // has a side tick.
  ctx.save();
  ctx.clip(face);
  const y0 = slab + shadow - 2;
  const cracks = [[rr - fw - 3, r.range(88, 104), 1, false]];
  if (w >= 500) cracks.push([w * (0.28 + r.range(-0.08, 0.08)), r.range(112, 130), r() < 0.5 ? -1 : 1, true]);
  for (const [x, len, s, tick] of cracks) {
    const pts = [[x, y0], [x - s * 7, y0 + len * 0.3], [x + s * 4, y0 + len * 0.62], [x - s * 5, y0 + len]];
    stroke(ctx, pts, LINE.prop);
    stroke(ctx, [pts[2], [pts[2][0] + s * 15, pts[2][1] + len * 0.24]], LINE.detail);
    if (tick) stroke(ctx, [pts[1], [pts[1][0] - s * 14, pts[1][1] + 9]], LINE.detail);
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

  // A round clump of grass tucked against the inner side of each stump,
  // and nothing else on the open tread.
  for (const [x, k] of [[16 + 17, 1], [w - 16 - 17, -1]]) clump(ctx, x, 0, k);
}

// A clump of grass sitting on (x, 0): three round lobes, silver with an ash
// shade, under one small outline. k = 1 leans it right, -1 left.
function clump(ctx, x, y, k) {
  const p = shape.lobes([[x - k * 2, y - 5, 6, 5.5], [x + k * 5, y - 7.5, 6.5, 7.5], [x + k * 11, y - 4.5, 5, 4.5]]);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 30, y - 30, 60, 30);
  ctx.clip();
  shapeCel(ctx, p, { fill: C.silver, shade: C.ash, depth: 3, line: LINE.small });
  ctx.restore();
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

// A fat, lopsided boulder inside its block's box, its top flat and paper
// from end to end: that is where you land. No two side by side or one on
// another are alike. Each block takes a variant from where it stands (see
// rockVariant): which flank stands in from the box (2-6 px) while the other
// is flush and spreads a little at the foot, how far both lean (up to 3 px),
// which upper corner is the big round one, and how many small cracks run
// into its face (none, one or two). A silver rock with one shadow side and
// one flat facet. One that can be smashed is split from top to bottom, the
// dark inside showing: a sound rock's small cracks never reach its foot and
// never show the dark.
const ROCK_PAD = 16;
const ROCK_TREAD = 12;

// The variant of a block: an index (it goes into the sprite's key) built
// from its place. A stack's rows take turns at which flank stands in, so a
// column of them zigzags instead of lining up.
function rockVariant(b) {
  const row = Math.floor(b.y / b.h);
  const side = (row + (hash(b.x * 0.37, 3) < 0.5 ? 0 : 1)) % 2;
  const inset = Math.floor(hash(b.x * 0.173 + b.y * 0.051, 7) * 3);
  const tilt = Math.floor(hash(b.x * 0.71 + 1.3, b.y * 0.37) * 3);
  const big = Math.floor(hash(b.y * 0.29 + 0.4, b.x * 0.013) * 2);
  const cracks = Math.floor(hash(b.x * 0.29 + 5, b.y * 0.11 + 2) * 3);
  return side + 2 * (inset + 3 * (tilt + 3 * (big + 2 * cracks)));
  // cracks: 0 none, 1 one, 2 two
}

function rockParams(v) {
  const side = v % 2;
  v = (v - side) / 2;
  const inset = v % 3;
  v = (v - inset) / 3;
  const tilt = v % 3;
  v = (v - tilt) / 3;
  const big = v % 2;
  const cracks = (v - big) / 2;
  // side 0: the left flank stands in; inset 2, 4 or 6 px; tilt -3, 0 or 3 px
  // (the top leans that way); big 0: the left upper corner is the round one.
  return { side, inset: 2 + inset * 2, tilt: (tilt - 1) * 3, big, cracks };
}

function block(ctx, b, g) {
  const v = rockVariant(b);
  const p = ROCK_PAD;
  // A block on legs: its trestle goes in first, under it. crate.js draws it
  // through skins.blockLegs just before this; with a crate.js that does not,
  // the block draws its own.
  if (b.legs && legsDrawn !== b) blockLegs(ctx, b);
  legsDrawn = null;
  stamp(ctx, `mtn:boulder:${b.w}:${b.h}:${b.breakable ? 1 : 0}:${v}`, b.w + p * 2, b.h + p * 2, p, p, b.x, b.y, (c) => paintBoulder(c, b.w, b.h, b.breakable, v));
}

// The outline, its box's top left at the origin. The top runs flat between
// the two upper corners; each flank goes from under its corner (x at the
// shoulder) down to the foot (x at the foot), bowing out a little.
function rockPath(w, h, { side, inset, tilt, big }) {
  const rb = Math.min(17, Math.min(w, h) * 0.22); // the big round corner
  const rs = 8; // the other one
  const rl = big ? rs : rb;
  const rr = big ? rb : rs;
  const fr = 12; // the foot's corners
  const inL = side === 0 ? inset : 0;
  const inR = side === 1 ? inset : 0;
  // The flank that stands in does so at the shoulder and less at the foot;
  // the flush one spreads 3 px past the box at the foot. Both lean by tilt,
  // so the rock sits wider at the foot than at the top, like a rock at rest.
  const xLt = inL + tilt / 2;
  const xLb = inL ? inL * 0.35 : -3;
  const xRt = w - inR + tilt / 2;
  const xRb = inR ? w - inR * 0.35 : w + 3;
  const bowL = inL ? 1 : 2.5;
  const bowR = inR ? 1 : 2.5;
  const p = new Path2D();
  p.moveTo(rl, 0);
  p.lineTo(w - rr, 0);
  p.quadraticCurveTo(Math.max(w, xRt), 0, xRt, rr);
  p.quadraticCurveTo(Math.max(xRt, xRb) + bowR * 2, (rr + h - fr) / 2, xRb, h - fr);
  p.quadraticCurveTo(xRb, h, xRb - fr, h);
  p.lineTo(xLb + fr, h);
  p.quadraticCurveTo(xLb, h, xLb, h - fr);
  p.quadraticCurveTo(Math.min(xLt, xLb) - bowL * 2, (rl + h - fr) / 2, xLt, rl);
  p.quadraticCurveTo(Math.min(0, xLt), 0, rl, 0);
  p.closePath();
  const x0 = Math.min(xLt, xLb) - bowL;
  const x1 = Math.max(xRt, xRb) + bowR;
  p.bounds = [x0, 0, x1 - x0, h];
  p.size = Math.min(w, h);
  return p;
}

function paintBoulder(ctx, w, h, cracked, v) {
  const P = rockParams(v);
  const body = rockPath(w, h, P);
  cel(ctx, body, { fill: C.silver, shade: C.ash, depth: Math.min(w, h) * 0.14 });
  ctx.save();
  ctx.clip(body);
  if (cracked) {
    // The split: a zigzag, widest in the middle. [x, y, half width]
    const pts = [[0.5, 0, 2], [0.42, 0.22, 5], [0.58, 0.42, 8], [0.42, 0.62, 8], [0.56, 0.82, 5], [0.47, 1, 2]].map(([u, k, hw]) => [w * u, h * k, hw]);
    flat(ctx, shape.poly([...pts.map(([x, y, hw]) => [x - hw, y]), ...pts.map(([x, y, hw]) => [x + hw, y]).reverse()]), C.ink, 0);
    stroke(ctx, [[w * 0.58, h * 0.42], [w * 0.78, h * 0.36], [w * 0.86, h * 0.46]], LINE.detail);
    stroke(ctx, [[w * 0.42, h * 0.62], [w * 0.22, h * 0.7]], LINE.detail);
  } else {
    // One flat facet on the lower right, the side away from the light.
    const k = [0.6, 0.52, 0.66][(P.cracks + P.big + (P.tilt > 0 ? 1 : 0)) % 3];
    ctx.fillStyle = C.ash;
    ctx.fill(shape.poly([[w * k, h + 4], [w * (k + 0.2), h * 0.46], [w + 30, h * 0.34], [w + 30, h + 4]]));
    // Small cracks (none, one or two), each a short kinked line: one down
    // from the tread into the lit face, one in from the left flank. Where
    // they start and which way they kink changes with the rock.
    const T = ROCK_TREAD;
    const lean = P.tilt >= 0 ? 1 : -1;
    if (P.cracks >= 1) {
      const cx = w * [0.26, 0.38, 0.46][(P.inset / 2 + P.side) % 3];
      const d = (h - T) * (P.big ? 0.3 : 0.42);
      stroke(ctx, [[cx, T], [cx - lean * 5, T + d * 0.5], [cx + lean * 2, T + d]], LINE.detail);
      if (P.big) stroke(ctx, [[cx - lean * 5, T + d * 0.5], [cx - lean * 11, T + d * 0.68]], LINE.detail);
    }
    if (P.cracks >= 2) {
      const y = h * (P.side ? 0.68 : 0.56);
      const x0 = (P.side === 0 ? P.inset : 0) - 2;
      stroke(ctx, [[x0, y], [x0 + w * 0.14, y + lean * 4], [x0 + w * 0.2, y - lean * 2]], LINE.detail);
    }
  }
  // The tread: the rock's own flat top, paper and 12 px deep from end to
  // end, following it a little way round its two corners.
  const tread = new Path2D();
  tread.addPath(body);
  tread.addPath(body, new DOMMatrix().translate(0, ROCK_TREAD));
  ctx.beginPath();
  ctx.rect(-30, -10, w + 60, ROCK_TREAD + 18);
  ctx.clip();
  ctx.fillStyle = C.paper;
  ctx.fill(tread, "evenodd");
  if (cracked) {
    // The split runs on up through the tread.
    flat(ctx, shape.poly([[w * 0.5 - 2.5, -2], [w * 0.5 + 2.5, -2], [w * 0.5 + 3.5, ROCK_TREAD + 1], [w * 0.5 - 3.5, ROCK_TREAD + 1]]), C.ink, 0);
  }
  ctx.restore();
  ink(ctx, body);
}

// A block on legs (b.legs), standing on b.footY: a mine trestle from its
// underside down to the floor, two splayed silver legs on stone footings and
// a cap beam under the rock, round a slate hollow with the rock's charcoal
// shadow across its top, so the crawl space reads at a glance as an opening
// to slide through, not as more rock. Nothing crosses the opening. Drawn per
// frame (it depends on footY); without footY it takes crate.js's default
// crawl space.
const LEG_CLEAR = 56;
let legsDrawn = null; // the block whose legs blockLegs has just drawn

function blockLegs(ctx, b) {
  legsDrawn = b;
  const foot = b.footY ?? b.y + b.h + LEG_CLEAR;
  if (foot > b.y + b.h + 8) drawRockLegs(ctx, b, foot);
}

function drawRockLegs(ctx, b, foot) {
  const top = b.y + b.h - 6; // tucked up under the rock's foot
  const inset = Math.min(16, b.w * 0.18);
  const lx = b.x + inset;
  const rx = b.x + b.w - inset;
  // The crawl space: a slate backing, round at the bottom corners, with the
  // rock's shadow lying across its top.
  const hollow = shape.round(lx, top, rx - lx, foot - top + 2, 6);
  ctx.fillStyle = C.slate;
  ctx.fill(hollow);
  ctx.save();
  ctx.clip(hollow);
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(lx, top, rx - lx, 16);
  ctx.restore();
  for (const [x, k] of [[lx, -1], [rx, 1]]) {
    const leg = shape.poly([[x - 7, top], [x + 7, top], [x + 7 + k * 6, foot - 4], [x - 7 + k * 6, foot - 4]]);
    shapeCel(ctx, leg, { fill: C.silver, shade: C.ash, depth: 4 });
    shapeCel(ctx, shape.round(x + k * 6 - 13, foot - 8, 26, 9, 4), { fill: C.silver, shade: C.ash, depth: 2.5, line: LINE.small });
  }
  // The cap beam the rock sits on, just under it.
  shapeCel(ctx, shape.round(b.x + 4, top - 2, b.w - 8, 12, 4), { fill: C.silver, shade: C.charcoal, depth: 3.5 });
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
  parts.gaps = cracks.map((c) => c[3][0]); // where each crack opens at the bottom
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
    // Pebbles drop out of the opening cracks, one after another.
    const gaps = parts.gaps;
    for (let j = 0; j < 6; j++) {
      const t0 = 0.03 + j * 0.08;
      if (t < t0) continue;
      const k = t - t0;
      const i = j % gaps.length;
      const s = i - (parts.length - 2) / 2; // the crack spreads with the chunks beside it
      const px = gaps[i] + s * (1 + go * 2.5) + [-3, 4, 1, -4, 3, -1][j];
      const py = CRUMB.deep - 4 + 0.5 * 600 * k * k;
      const pr = [7.5, 6.5, 8.5, 7, 8, 6.5][j];
      shapeCel(ctx, shape.oval(px, py, pr, pr * 0.86), { fill: C.silver, shade: C.ash, depth: 2.6, line: LINE.small });
    }
  }
}

// ---------------------------------------------------------------- rope swings

// The hook: a thick rope that comes straight down from over the top edge
// (like the lift's and the shelf's ropes: the rope is all that crosses the
// HUD band), lashed round a short sawn-off branch that hangs level on it
// just under that band, and a big iron ring with a soft paper halo behind
// it that swells on the beat, so it reads at speed.
const HOOK = { knot: 108, ring: 21, hole: 10, halo: 34 };

function hook(ctx, k, g) {
  const { x, y } = k;
  const swung = g.hero?.swing?.hook === k;
  const sw = swung ? 0 : Math.sin(g.time * 1.5 + x) * 3;
  const rx = x + sw;
  stamp(ctx, "mtn:bough", BOUGH.box[0], BOUGH.box[1], BOUGH.origin[0], BOUGH.origin[1], x, HOOK.knot, paintBough);
  rope(ctx, [[x, -20], [x, HOOK.knot - 12]], 7, { core: C.paper });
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
  shapeCel(ctx, shape.round(x - 7, HOOK.knot - 19, 14, 22, 5), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  const ring = new Path2D();
  ring.arc(rx, y, HOOK.ring, 0, TAU);
  ring.moveTo(rx + HOOK.hole, y);
  ring.arc(rx, y, HOOK.hole, 0, TAU, true);
  cel(ctx, ring, { fill: C.paper, shade: C.silver, bounds: [rx - HOOK.ring, y - HOOK.ring, HOOK.ring * 2, HOOK.ring * 2], depth: 5 });
  ink(ctx, ring, LINE.big);
}

// The branch on a hook's rope, in the quiet finish: a short level piece of
// limb, sawn off at its root end (a paper cut-ring shows there) and tapering
// to a round tip, with a broken twig at its elbow. It lies wholly between
// y 84 and the knot, under the HUD band. Points are relative to the knot;
// the limb is `w` thick at its root and `tip` at its end.
const BOUGH = {
  line: [[38, -13], [14, -10.5], [-8, -7], [-30, -5]],
  w: 15,
  tip: 10,
  stub: [[13, -15], [17, -19.5]], // a broken-off twig at the elbow
  box: [100, 44],
  origin: [46, 34],
};

// A smooth spine through `pts` (Catmull-Rom), as a list of points about
// `step` px apart.
function spine(pts, step = 6) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// A limb along `pts`, w0 thick at the first point tapering to w1 at the
// last, with a round end there: one closed outline.
function limb(pts, w0, w1) {
  const s = spine(pts);
  const left = [];
  const right = [];
  s.forEach(([x, y], i) => {
    const [ax, ay] = s[Math.max(0, i - 1)];
    const [bx, by] = s[Math.min(s.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    const hw = (w0 + (w1 - w0) * (i / (s.length - 1))) / 2;
    left.push([x + nx * hw, y + ny * hw]);
    right.push([x - nx * hw, y - ny * hw]);
  });
  const p = new Path2D();
  left.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  const [ex, ey] = s[s.length - 1];
  const [px, py] = s[s.length - 2];
  const a = Math.atan2(ey - py, ex - px);
  p.arc(ex, ey, w1 / 2, a + Math.PI / 2, a - Math.PI / 2, true);
  right.reverse().forEach(([x, y]) => p.lineTo(x, y));
  p.closePath();
  const xs = [...left, ...right].map((q) => q[0]);
  const ys = [...left, ...right].map((q) => q[1]);
  p.bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  p.size = Math.min(w0, w1);
  return p;
}

function paintBough(ctx) {
  const wood = limb(BOUGH.line, BOUGH.w, BOUGH.tip);
  const stub = limb(BOUGH.stub, 6.5, 5.5);
  // One silhouette: the outline of both behind, then the fills, then the
  // twig's broken end and the sawn root's cut-ring.
  inkBehind(ctx, wood, QUIET.line, QUIET.ink);
  inkBehind(ctx, stub, QUIET.line, QUIET.ink);
  cel(ctx, stub, { fill: QUIET.wood, shade: QUIET.woodShade, depth: 2.5, line: 0 });
  cel(ctx, wood, { fill: QUIET.wood, shade: QUIET.woodShade, depth: 4, line: 0 });
  const [sx, sy] = BOUGH.stub[1];
  shapeCel(ctx, shape.oval(sx, sy, 2.6, 2.2, -0.7), { fill: QUIET.trim, line: LINE.thin, outline: QUIET.ink });
  const [rx, ry] = BOUGH.line[0];
  shapeCel(ctx, shape.oval(rx, ry, 3.6, BOUGH.w / 2, 0.1), { fill: C.paper, line: LINE.thin, outline: QUIET.ink });
  ctx.strokeStyle = QUIET.trimShade;
  ctx.lineWidth = LINE.thin;
  ctx.beginPath();
  ctx.ellipse(rx, ry, 1.4, BOUGH.w / 2 - 3.5, 0.1, 0, TAU);
  ctx.stroke();
}

// ---------------------------------------------------------------- hoist lift

// A mine hoist: a chunky plank deck hung on two ropes from a pulley block
// that rides up and down with it, on one rope out of the top of the frame.
// The block hangs just clear of the cap of a hero standing on the deck, so
// nothing sits under the HUD but that one thin rope. Its wheel turns as the
// deck rides.
// block: how far above the deck the wheel's centre rides. The frame's
// bottom is then 15 px over the cap of a hero standing on the deck.
const LIFT = { slab: 26, tread: 10, band: 12, pulley: 15, block: 238 };

function lift(ctx, l) {
  const { x, y, w } = l;
  const cx = x + w / 2;
  const by = y - LIFT.block; // the wheel's centre
  rope(ctx, [[cx, -20], [cx, by - 26]], 5);
  for (const [ex, k] of [[x + 18, -1], [x + w - 18, 1]]) rope(ctx, [[cx + k * 11, by + 14], [ex, y - 8]], 4.5);
  stamp(ctx, "mtn:block", 60, 72, 30, 40, cx, by, paintBlock);
  ctx.save();
  ctx.translate(cx, by);
  ctx.rotate(y / LIFT.pulley);
  stamp(ctx, "mtn:sheave", 40, 40, 20, 20, 0, 0, paintSheave);
  ctx.restore();
  stamp(ctx, `mtn:lift:${w}`, w + 12, LIFT.slab + LIFT.band + 26, 6, 14, x, y, (c) => paintLiftDeck(c, w));
}

// The block's frame, centred on the wheel's axle: silver cheeks round the
// wheel's slot and an eye on top for the hoist rope, under one outline,
// with a pin at each lower corner where a deck rope is tied.
function paintBlock(ctx) {
  const R = LIFT.pulley;
  const eye = shape.oval(0, -R - 13, 6.5, 7.5);
  const frame = shape.round(-R - 7, -R - 7, (R + 7) * 2, (R + 7) * 2, R + 5);
  for (const p of [eye, frame]) inkBehind(ctx, p, LINE.small);
  ctx.fillStyle = C.ink;
  ctx.fill(eye);
  cel(ctx, frame, { fill: C.silver, shade: C.ash, depth: 4 });
  dot(ctx, 0, -R - 13, 2.8, C.silver);
  // The slot the wheel runs in, and the two pins.
  dot(ctx, 0, 0, R + 1.5);
  for (const k of [-1, 1]) dot(ctx, k * 11, 14, 3.2);
}

// The wheel, centred on its axle: a paper face, three spokes and a hub.
function paintSheave(ctx) {
  const R = LIFT.pulley;
  dot(ctx, 0, 0, R - 2, C.paper);
  for (let k = 0; k < 3; k++) {
    const a = (k * TAU) / 3;
    stroke(ctx, [[0, 0], [Math.cos(a) * (R - 3), Math.sin(a) * (R - 3)]], 3.5);
  }
  dot(ctx, 0, 0, 5, C.silver);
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

// ---------------------------------------------------------------- springboard

// A springboard in the zone's own timber and stone: a plank (a paper tread
// on a silver face with a charcoal underside, under one 4 px outline) on a
// fat ink coil that runs down into a socket of slate rock lying on the
// ledge, so the coil has room to show its turns. It squashes as it throws
// the hero (squish) and gives a little on every beat, and on the beat two
// short arcs spring out from each end of the plank (wider ones as it
// fires): on a ledge of still rock it is the one thing that bounces to the
// music. No words.
const SPRING = { plank: 12, tread: 4.5, over: 3, turns: 3, rx: 19, ry: 3.5, wire: 6, core: 2.4, sink: 8, socket: [31, 6.5], hole: [22, 3.8] };

function spring(ctx, s, g) {
  const { x, w } = s;
  const cx = x + w / 2;
  const base = s.base ?? s.y + (s.h ?? 24);
  const k = s.squish ?? 0; // 1 as it fires, back to 0 a fifth of a second later
  const beat = g?.beat ?? 0;
  const top = s.y + k * 12 + (k > 0 ? 0 : beat * 2);
  const sy = base + SPRING.sink; // the socket's middle, lying in the ledge's tread
  stamp(ctx, "mtn:socket", 72, 24, 36, 12, cx, sy, paintSocket);
  springCoil(ctx, cx, top + SPRING.plank - 5, sy + 3);
  stamp(ctx, "mtn:socketlip", 72, 20, 36, 6, cx, sy, paintSocketLip);
  stamp(ctx, `mtn:plank:${w}`, w + SPRING.over * 2 + 12, SPRING.plank + 12, SPRING.over + 6, 6, x, top, (c) => paintPlank(c, w));
  const pulse = k > 0 ? k : beat;
  if (pulse < 0.04) return;
  const out = (1 - pulse) * (k > 0 ? 14 : 8);
  ctx.save();
  ctx.globalAlpha *= Math.min(1, pulse * 1.6);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.small;
  ctx.lineCap = "round";
  const my = top + SPRING.plank / 2;
  for (const side of [-1, 1]) {
    const ex = side < 0 ? x - SPRING.over : x + w + SPRING.over;
    const a = side < 0 ? Math.PI : 0;
    for (const r of k > 0 ? [11, 20] : [8, 15]) {
      ctx.beginPath();
      ctx.arc(ex - side * 6, my, r + out, a - 0.55, a + 0.55);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// The socket, centred on its hole: a collar of slate rock round a dark hole.
function paintSocket(ctx) {
  const [cw, ch] = SPRING.socket;
  const [hw, hh] = SPRING.hole;
  shapeCel(ctx, shape.oval(0, 0, cw, ch), { fill: C.slate, light: C.ash, shade: C.charcoal, depth: 2.5, line: LINE.small });
  ctx.fillStyle = C.ink;
  ctx.fill(shape.oval(0, -0.5, hw, hh));
}

// The collar's near lip, drawn again over the coil where it goes down.
function paintSocketLip(ctx) {
  const [cw, ch] = SPRING.socket;
  const [hw, hh] = SPRING.hole;
  const lip = new Path2D();
  lip.ellipse(0, 0, cw + 3, ch + 3, 0, 0, Math.PI);
  lip.ellipse(0, -0.5, hw, hh, 0, Math.PI, 0, true);
  lip.closePath();
  ctx.save();
  ctx.clip(lip);
  shapeCel(ctx, shape.oval(0, 0, cw, ch), { fill: C.slate, light: C.ash, shade: C.charcoal, depth: 2.5, line: LINE.small });
  ctx.restore();
  const edge = new Path2D();
  edge.ellipse(0, -0.5, hw, hh, 0, 0.14, Math.PI - 0.14);
  ink(ctx, edge, LINE.thin);
}

// The coil from under the plank (y0) down into the socket (y1): a helix seen
// from a little above. Its far half is a thin slate wire; its near half a
// fat ink wire with a silver core, each turn stroked on its own from the top
// down, so the turns stay apart even when they sit close (squashed, or at
// rest in the short room the springboard has).
function springCoil(ctx, cx, y0, y1) {
  const { turns, rx, ry, wire, core } = SPRING;
  const n = turns + 0.5;
  const pitch = Math.max(0, y1 - y0 - ry * 2) / n;
  const steps = Math.round(n * 24);
  const at = (i) => {
    const a = (i / 24) * TAU - Math.PI / 2;
    return [cx - Math.cos(a) * rx, y0 + ry + (i / 24) * pitch + Math.sin(a) * ry, Math.sin(a) > 0];
  };
  // The runs of the wire on each side, each a list of points.
  const runs = { far: [], near: [] };
  let run = null;
  let side = null;
  for (let i = 0; i <= steps; i++) {
    const [px, py, front] = at(i);
    const k = front ? "near" : "far";
    if (k !== side) {
      if (run) run.push([px, py]); // on to where the wire turns away
      run = [at(Math.max(0, i - 1)).slice(0, 2)];
      runs[k].push(run);
      side = k;
    }
    run.push([px, py]);
  }
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const line = (pts, w, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  for (const pts of runs.far) line(pts, LINE.small, C.slate);
  for (const pts of runs.near) {
    line(pts, wire, C.ink);
    line(pts, core, C.silver);
  }
  ctx.restore();
}

// The plank, its top left corner at the origin.
function paintPlank(ctx, w) {
  const { plank, tread, over } = SPRING;
  const board = shape.round(-over, 0, w + over * 2, plank, 5);
  cel(ctx, board, { fill: C.silver, shade: C.charcoal, depth: 4.5 });
  ctx.save();
  ctx.clip(board);
  ctx.fillStyle = C.paper;
  ctx.fillRect(-over - 2, -2, w + over * 2 + 4, tread + 2);
  ctx.restore();
  ink(ctx, board);
}

// ---------------------------------------------------------------- the boss lever

// The boss level's lever, the one thing that holds the Captain's cart off: a
// mine switch-stand. A squat slate stone (no paper top: nothing to stand
// on) bound by an ash iron band, a 6 px ink arm and a big paper knob; the
// same footprint and arm as the game's own lever. No words. While the hero
// comes up to it the knob throbs on the beat between two rings of noise;
// while a whistle would pull it right now (s.lit), a paper glow swells
// behind the knob and the rings turn bold and steady.
const LEVER = { w: 44, h: 34, arm: 40, pivot: 30, knob: 9 };

function paintSwitchStand(ctx) {
  const { w, h } = LEVER;
  const stone = new Path2D();
  stone.moveTo(-w / 2, 0);
  stone.lineTo(-w / 2 + 2, -h + 11);
  stone.quadraticCurveTo(-w / 2 + 3, -h, -w / 2 + 14, -h);
  stone.lineTo(w / 2 - 11, -h);
  stone.quadraticCurveTo(w / 2 - 2, -h, w / 2 - 1, -h + 9);
  stone.lineTo(w / 2, 0);
  stone.closePath();
  stone.bounds = [-w / 2, -h, w, h];
  stone.size = h;
  cel(ctx, stone, { fill: C.slate, light: C.ash, shade: C.charcoal, depth: 5 });
  ctx.save();
  ctx.clip(stone);
  // The iron band round its middle, a rivet at each end.
  shapeCel(ctx, shape.rect(-w / 2 - 4, -h * 0.56, w + 8, 9), { fill: C.ash, shade: C.slate, depth: 2.5, line: LINE.thin });
  for (const k of [-1, 1]) dot(ctx, k * (w / 2 - 7), -h * 0.56 + 4.5, 2.1, C.charcoal);
  ctx.restore();
  ink(ctx, stone);
  // The slot the arm comes out of.
  ctx.fillStyle = C.ink;
  ctx.fill(shape.round(-9, -h - 1.5, 18, 7, 3.5));
}

function lever(ctx, s, g) {
  const { x, y } = s;
  const { arm, pivot, knob } = LEVER;
  const a = -0.7 + (s.flipped ?? 0) * 1.4;
  const py = y - pivot;
  const kx = x + Math.sin(a) * arm;
  const ky = py - Math.cos(a) * arm;
  const beat = g?.beat ?? 0;
  const lit = !s.used && !!s.lit;
  const waiting = !s.used && (lit || (g?.hero && g.hero.x < x && x - g.hero.x < 500));
  stamp(ctx, "mtn:switchstand", LEVER.w + 14, LEVER.h + 14, LEVER.w / 2 + 7, LEVER.h + 7, x, y, paintSwitchStand);
  const r = knob * (1 + (waiting ? 0.16 * beat : 0));
  if (lit) {
    // The glow: a paper disc behind the knob that swells on the beat.
    ctx.beginPath();
    ctx.arc(kx, ky, 24 + beat * 6, 0, TAU);
    ctx.fillStyle = alpha(C.paper, 0.9);
    ctx.fill();
    ctx.strokeStyle = C.silver;
    ctx.lineWidth = LINE.small;
    ctx.stroke();
  }
  stroke(ctx, [[x, py], [kx, ky]], 6);
  shapeCel(ctx, shape.oval(x, py, 5.5), { fill: C.silver, shade: C.ash, depth: 2.5, line: LINE.small });
  shapeCel(ctx, shape.oval(kx, ky, r), { fill: C.paper, shade: C.silver, depth: 3.5, line: lit ? LINE.big : LINE.prop });
  if (!waiting) return;
  // Rings of noise either side of the knob: pulsing while the hero comes
  // up to it, bold and steady (and one more) while it is lit.
  ctx.save();
  if (!lit) ctx.globalAlpha *= 0.55 + 0.45 * Math.sin(g.time * 6);
  ctx.lineCap = "round";
  for (const [w, color] of [[LINE.small + (lit ? 4 : 3), C.ink], [LINE.small, C.paper]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (const side of [0, Math.PI]) {
      for (const d of lit ? [10, 19] : [10]) {
        ctx.moveTo(kx + Math.cos(side - 0.6) * (r + d), ky + Math.sin(side - 0.6) * (r + d));
        ctx.arc(kx, ky, r + d, side - 0.6, side + 0.6);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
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
  stack: [-276, -244], // the top of the smokestack's crown, which leans back
  pipe: [-268, -150], // the foot of the stack's pipe, inside the boiler
  pivot: [-92, -20], // the front wheel's contact point: the cart rocks about it
  rock: 0.026, // how far it tips forward on the beat, in radians: the front only ever dips
  chuff: 0.1, // how long the crown squashes each time it puffs
};

// The point (x, y) of the cart turned by angle a about the pivot.
function rocked([x, y], a) {
  const [px, py] = CART.pivot;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c];
}

class MineCart extends Chaser {
  smokeOrigins() {
    // Puffs leave the crown where the last frame drew it.
    return [rocked(CART.stack, this.tilt ?? 0)];
  }

  paint(ctx, g) {
    const t = g.time;
    // The track: one rail on timber posts that stand still in the world.
    const off = ((((g.camX ?? 0) + this.bow) % CART.post) + CART.post) % CART.post;
    for (let x = -off; x > -this.bow - 60; x -= CART.post) {
      shapeCel(ctx, shape.rect(x - 8, CART.rail + 6, 16, 140), { fill: C.silver, shade: C.ash, depth: 5 });
    }
    shapeCel(ctx, shape.round(-this.bow - 40, CART.rail, this.bow + 46, 9, 4), { fill: C.charcoal, light: C.slate, depth: 3 });

    // On the beat the cart bucks: it tips forward over its front wheel, the
    // back wheels kicking up off the rail.
    this.tilt = (g.beat ?? 0) * CART.rock;
    ctx.save();
    ctx.translate(...CART.pivot);
    ctx.rotate(this.tilt);
    ctx.translate(-CART.pivot[0], -CART.pivot[1]);

    stamp(ctx, "mtn:cart", 380, 260, 340, 270, 0, 0, paintCart);
    // The stack's crown squashes as each puff leaves it.
    const puff = this.smoke[this.smoke.length - 1];
    const sq = puff && puff.life < CART.chuff ? 1 - 0.1 * (1 - puff.life / CART.chuff) : 1;
    ctx.save();
    ctx.translate(CART.stack[0] + 2, CART.stack[1] + 28);
    ctx.rotate(-0.11);
    ctx.scale(1 / Math.sqrt(sq), sq);
    stamp(ctx, "mtn:cart:crown", 64, 44, 32, 38, 0, 0, paintCrown);
    ctx.restore();
    // The Captain rides in the tub among the ore; its rim hides him below
    // the shoulders.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-260, -320, 260, 320 + CART.rim);
    ctx.clip();
    captain(ctx, -150, CART.rim - 4, t * ((g.bpm ?? 120) / 120), 1.12, { rim: C.paper });
    ctx.restore();
    const ore = shape.lobes([[-229, CART.rim - 2, 10, 9.5], [-211, CART.rim - 6, 11.5, 11], [-219, CART.rim - 13, 7.5, 7]]);
    inkBehind(ctx, ore, LINE.small);
    cel(ctx, ore, { fill: C.slate, shade: C.charcoal, light: C.ash, depth: 4 });
    shapeCel(ctx, shape.round(-246, CART.rim - 14, 208, 16, 7), { fill: C.silver, shade: C.ash, light: C.paper, depth: 4, line: LINE.big });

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
    ctx.restore();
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

// The stack's crown, its foot at the origin: an ink flare with a paper
// band round its mouth. Painted in a 64 x 44 box.
function paintCrown(ctx) {
  const crown = shape.poly([[-10, 2], [-22, -26], [22, -26], [10, 2]]);
  inkBehind(ctx, crown, LINE.prop);
  ctx.fillStyle = C.ink;
  ctx.fill(crown);
  shapeCel(ctx, shape.round(-25, -32, 50, 9, 4), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.prop });
}

// The cart's still parts, its front at the origin: the chassis, a pot-
// bellied boiler with a tall stack leaning back from it, the ore tub the
// Captain rides in, round-bellied, and a striped buffer beam low at the
// front. (The crown of the stack is drawn on its own: it puffs.)
function paintCart(ctx) {
  // Chassis.
  shapeCel(ctx, shape.round(-316, -64, 286, 18, 6), { fill: C.charcoal, light: C.slate, depth: 4, line: LINE.big });
  // The stack's pipe, leaning back toward the crown.
  const [px, py] = CART.pipe;
  const [cx, cy] = [CART.stack[0] + 2, CART.stack[1] + 28];
  const pipe = shape.poly([[px - 9, py], [cx - 8, cy], [cx + 8, cy], [px + 9, py]]);
  inkBehind(ctx, pipe, LINE.prop);
  ctx.fillStyle = C.ink;
  ctx.fill(pipe);
  // Boiler: a pot-bellied drum with two paper hoops and a whistle on top.
  shapeCel(ctx, shape.round(-302, -182, 22, 12, 4), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  const boiler = new Path2D();
  boiler.moveTo(-292, -172);
  boiler.lineTo(-246, -172);
  boiler.quadraticCurveTo(-232, -172, -231, -158);
  boiler.quadraticCurveTo(-222, -112, -232, -72);
  boiler.quadraticCurveTo(-234, -60, -248, -60);
  boiler.lineTo(-290, -60);
  boiler.quadraticCurveTo(-304, -60, -306, -72);
  boiler.quadraticCurveTo(-316, -112, -307, -158);
  boiler.quadraticCurveTo(-306, -172, -292, -172);
  boiler.closePath();
  cel(ctx, boiler, { fill: C.charcoal, light: C.slate, bounds: [-312, -172, 86, 112], depth: 10, gap: 5 });
  ctx.save();
  ctx.clip(boiler);
  ctx.fillStyle = C.paper;
  for (const y of [-148, -96]) ctx.fillRect(-320, y, 100, 8);
  ctx.restore();
  ink(ctx, boiler, LINE.big);
  // The ore tub: wider at the top, its sides bowed out and its bottom
  // corners round; two dark straps and a row of rivets.
  const rim = CART.rim;
  const tub = new Path2D();
  tub.moveTo(-238, rim);
  tub.lineTo(-46, rim);
  tub.quadraticCurveTo(-40, -111, -60, -70);
  tub.quadraticCurveTo(-63, -58, -75, -58);
  tub.lineTo(-209, -58);
  tub.quadraticCurveTo(-221, -58, -224, -70);
  tub.quadraticCurveTo(-244, -111, -238, rim);
  tub.closePath();
  cel(ctx, tub, { fill: C.silver, shade: C.ash, bounds: [-244, rim, 204, -58 - rim], depth: 12 });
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
  skins: { ledge, block, blockLegs, crumble, hook, lift, shelf, bar, spring, switch: lever },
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
