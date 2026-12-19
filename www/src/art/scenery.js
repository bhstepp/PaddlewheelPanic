// The River's backdrop, and the reference every other zone's scenery copies.
//
// Back to front: sky and sun, drifting clouds, two far ridges with a
// lighthouse, the far-shore town, three bands of river with a distant
// sidewheeler, a sailboat and gulls; then, in front of the playfield, the
// near water and a few mooring posts. Every static layer is painted once
// into an offscreen canvas and tiled.
//
// A backdrop's whole job is to sit quietly behind the play:
//   Value   Each layer is one or two flat tones, and each layer nearer the
//           camera is a little darker than the one behind it. Behind the
//           play band (y 280..600) everything stays between silver and ash.
//           Paper and ink belong to the playfield: back here paper is only
//           the sun, the clouds, the gulls, the wave dashes and the
//           lighthouse stripe, and never one long unbroken line (on the
//           playfield that marks a surface to land on). Nothing is darker
//           than ash (the distant boat's dark half comes closest) but the
//           gulls' wing tips, until the near water at the bottom of the
//           frame.
//   Line    None. Shapes are told apart by tone alone.
//   Detail  Few, big, round shapes with empty space between them. A house
//           is a wall, a roof and two windows; a tree is a blob on a stick.
import { PALETTE as C } from "./palette.js";
import { CONFIG } from "../config.js";
import { TAU, LINE, rng, makeLayer, layerRes, shape, cel, shadowDir, tone } from "./ink.js";
import { W, H, periodic, paintSky, sunDisc } from "./themes/common.js";

const WATER = CONFIG.waterY;
const HORIZON = 452; // the far shore's waterline

const HILLS_W = 3200;
const HILLS_TOP = 90;
const HILLS_OFF = 80; // headroom above the ridges for the lighthouse
const TOWN_W = 3600;
const TOWN_TOP = 250;
const BAND_W = 1600;
const FRONT_W = 3400;
const FRONT_TOP = 560;

// The value plan, far to near. tone(): 5 paper, 4 silver, 3 ash, 2 slate,
// 1 charcoal, 0 ink.
const SKY = [[0, C.silver], [0.35, tone(4.15)], [0.8, C.paper], [1, C.paper]];
const SUN = { x: 1040, y: 158, r: 58 };
const CLOUD_BELLY = tone(3.95);
const FAR_RIDGE = tone(4.05);
const FAR_TREE = [tone(3.8), tone(3.6)]; // crown, shadow
const NEAR_RIDGE = tone(3.78);
const NEAR_TREE = [tone(3.5), tone(3.25)];
const LIGHTHOUSE = tone(3.5);
const LIGHTHOUSE_DARK = tone(3.05);
const WALLS = [tone(4.1), tone(3.9)]; // about the ridges' own tones: the near town must not outshine the far hills
const ROOF = tone(3.25);
const PANE = tone(3.4);
const TREE = tone(3.55);
const TREE_SHADE = tone(3.3);
const QUAY = tone(3.2);
const SMOKE = tone(4.6);
const MIRROR = tone(3.45); // the far shore and the boats mirrored in the water
const GLINT = tone(4.2);
const BOAT_LIGHT = tone(4.3);
const BOAT_DARK = tone(3.2); // no darker than the town's roofs: the boat is as far off as they are
const SAIL = tone(4.6);
const NEAR_WATER = C.slate;
const DEEP_WATER = tone(1.45);
const NEAR_WAVES = [tone(3.2), tone(2.55), tone(2.2)]; // wave lines, top row to bottom
const NEAR_RIM = tone(3.8); // the near water's edge: lighter than the river behind it, well short of paper
const POST = C.ink;
const POST_LIT = C.charcoal;
const POST_TRIM = tone(2.7);
// The gull in flight has two finishes. In the sky it is part of the backdrop:
// flat tones and no line. Taking off from a bollard it is a playfield thing:
// paper and silver under one ink outline.
// (`gape` is half the height of the beak at its root: the ink outline hides
// the root, so the playfield beak starts out stouter.)
const SKY_GULL = { body: C.paper, belly: tone(3.65), wing: tone(3.3), farWing: C.ash, tip: tone(2.3), beak: C.ash, gape: 2.9, line: null };
const INK_GULL = { body: C.paper, belly: C.silver, wing: C.silver, farWing: C.ash, tip: C.ink, beak: C.ink, gape: 4.4, line: C.ink };

const BANDS = [
  // top, bottom, parallax; fill; swell: height of the rolling top edge (the
  // far band's edge is the far shore's straight waterline); waves: [cell
  // width, length, line width] of the wave dashes.
  { top: HORIZON, bottom: 500, parallax: 0.16, fill: tone(3.8), swell: 0, waves: [190, 16, 2.2], seed: 3 },
  { top: 500, bottom: 560, parallax: 0.45, fill: tone(3.5), swell: 2.5, waves: [250, 26, 2.8], seed: 5 },
  { top: 560, bottom: H, parallax: 1.0, fill: tone(3.2), swell: 3.5, waves: [320, 38, 3.4], seed: 9 },
];

let L = null;

function paintAll() {
  const res = layerRes();
  L = {
    sky: paintSky(res, HORIZON + 10, SKY, 0, (ctx) => sunDisc(ctx, SUN.x, SUN.y, SUN.r)),
    clouds: CLOUDS.map((lobes) => paintCloud(res, lobes)),
    hills: paintHills(res),
    town: paintTown(res),
    bands: BANDS.map((b) => paintBand(res, b)),
    boat: paintBoat(res),
    sail: paintSail(res),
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

// One wave dash: a short arched mark, `lw` thick in the middle and tapering
// to both tips, like a single stroke of a brush.
function dash(ctx, x, y, len, lw, color) {
  const rise = len * 0.09;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = lw * 0.4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + len / 2, y - rise * 2 - lw * 0.6, x + len, y);
  ctx.quadraticCurveTo(x + len / 2, y - rise * 2 + lw * 0.6, x, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// Layer edges are snapped to whole device pixels (see tile): these hold the
// context's horizontal scale and shift for the frame being drawn.
let gridScale = 1;
let gridShift = 0;

function readGrid(ctx) {
  const m = ctx.getTransform?.();
  gridScale = m?.a || 1;
  gridShift = m?.e || 0;
}

const snap = (x) => (Math.round(x * gridScale + gridShift) - gridShift) / gridScale;

// Draw a horizontally repeating layer at a parallax offset. Each copy
// starts and ends on a whole device pixel, so the layer behind never shows
// through as a hairline where two copies meet.
function tile(ctx, lay, offset, y) {
  const w = lay.w;
  let x = -(((offset % w) + w) % w);
  for (; x < W; x += w) {
    const x0 = snap(x);
    ctx.drawImage(lay.canvas, x0, y, snap(x + w) - x0, lay.h);
  }
}

// ---------------------------------------------------------------- clouds

const CLOUD_BASE = 160; // the flat bottom, in the 440 x 200 cloud layer
// The three clouds. Lobes left to right: [centre x, radius, how far the
// lobe sinks below the flat bottom].
const CLOUDS = [
  [[98, 30, 0], [152, 48, 6], [226, 64, 10], [300, 46, 6], [346, 28, 0]],
  [[108, 34, 0], [178, 58, 8], [262, 46, 4], [326, 32, 0]],
  [[94, 26, 0], [140, 40, 4], [206, 54, 8], [276, 60, 10], [342, 36, 0]],
];

// A chunky cloud: a few big round lobes on a flat bottom, a paper body and
// a flat belly with a crisp scalloped edge.
function paintCloud(res, lobes) {
  const lay = makeLayer(440, 200, res);
  const { ctx } = lay;
  const body = new Path2D();
  const lit = new Path2D();
  for (const [x, rad, sink] of lobes) {
    const y = CLOUD_BASE - rad + sink;
    body.moveTo(x + rad, y);
    body.arc(x, y, rad, 0, TAU);
    // The lit part of every lobe stops the same distance short of the
    // bottom; what is left below it is the belly.
    lit.moveTo(x - 3 + rad, y - sink - 11);
    lit.arc(x - 3, y - sink - 11, rad, 0, TAU);
  }
  const x0 = lobes[0][0];
  const x1 = lobes[lobes.length - 1][0];
  body.rect(x0, CLOUD_BASE - 26, x1 - x0, 26);
  ctx.beginPath();
  ctx.rect(0, 0, 440, CLOUD_BASE);
  ctx.clip();
  ctx.fillStyle = CLOUD_BELLY;
  ctx.fill(body);
  ctx.clip(body);
  ctx.fillStyle = C.paper;
  ctx.fill(lit);
  return lay;
}

// Two or three clouds on screen, drifting slowly and squashing on the beat.
function drawClouds(ctx, camX, g) {
  const span = 640;
  const off = camX * 0.05 + g.time * 7;
  const first = Math.floor(off / span);
  const k = 1 + g.beat * 0.05;
  for (let i = -1; i < 4; i++) {
    const cell = first + i;
    const sc = 0.6 + hash(cell, 2) * 0.36;
    const cx = cell * span - off + hash(cell, 1) * 220;
    const bottom = 136 + hash(cell, 3) * 116;
    const cl = L.clouds[((cell % 3) + 3) % 3];
    ctx.save();
    ctx.translate(cx + 220 * sc, bottom);
    ctx.scale(sc * k, sc / k);
    ctx.drawImage(cl.canvas, -220, -CLOUD_BASE, cl.w, cl.h);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- far hills and lighthouse

const LIGHT_X = 1120; // where the lighthouse stands on the hills layer

// A lollipop tree: a round crown on a stick, with one shadow shape.
function lollipop(ctx, x, base, r, [fill, shade]) {
  ctx.fillStyle = shade;
  ctx.fillRect(x - r * 0.12, base - r * 1.2, r * 0.24, r * 1.2 + 3);
  cel(ctx, shape.oval(x, base - r * 2, r, r * 1.08), { fill, shade, amount: 0.24 });
}

// The lighthouse: a small tapered silhouette with one paper stripe.
function lighthouse(ctx, x, base) {
  const dark = LIGHTHOUSE_DARK;
  const tower = shape.poly([[x - 16, base], [x - 9, base - 74], [x + 9, base - 74], [x + 16, base]]);
  ctx.fillStyle = LIGHTHOUSE;
  ctx.fill(tower);
  ctx.save();
  ctx.clip(tower);
  ctx.fillStyle = C.paper;
  ctx.fillRect(x - 18, base - 52, 36, 18);
  ctx.fillStyle = dark; // the shadow side
  ctx.globalAlpha = 0.45;
  ctx.fillRect(x + 4, base - 80, 16, 84);
  ctx.restore();
  // Gallery, lantern room and cap.
  flat(ctx, shape.rect(x - 12, base - 79, 24, 6), dark, 1);
  ctx.fillStyle = C.paper;
  ctx.fillRect(x - 7, base - 92, 14, 13);
  flat(ctx, shape.poly([[x - 10, base - 92], [x, base - 106], [x + 10, base - 92]]), dark, 2);
}

function paintHills(res) {
  const h = HORIZON - HILLS_TOP - HILLS_OFF + 6;
  const lay = makeLayer(HILLS_W, h + HILLS_OFF, res);
  const { ctx } = lay;
  ctx.translate(0, HILLS_OFF);
  // Two smooth overlapping ridges; the far one swells into a headland
  // under the lighthouse.
  const far = (x) => 108 + periodic(x, HILLS_W, [[30, 2, 0.4], [13, 5, 1.6]]) - 14 * Math.exp(-(((x - LIGHT_X) / 220) ** 2));
  const near = (x) => 168 + periodic(x, HILLS_W, [[24, 3, 2.2], [9, 7, 0.1]]);
  const ridge = (fn, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= HILLS_W; x += 8) ctx.lineTo(x, fn(x));
    ctx.lineTo(HILLS_W, h);
    ctx.closePath();
    ctx.fill();
  };
  ridge(far, FAR_RIDGE);
  lighthouse(ctx, LIGHT_X, far(LIGHT_X) + 3);
  for (const [x, r] of [[470, 8], [492, 10], [1660, 9], [2290, 10], [2314, 8]]) {
    lollipop(ctx, x, far(x) + 2, r, FAR_TREE);
  }
  ridge(near, NEAR_RIDGE);
  for (const [x, r] of [[236, 13], [268, 10], [770, 12], [1470, 11], [1498, 14], [1530, 10], [1980, 13], [2560, 12], [2930, 10], [2958, 13]]) {
    lollipop(ctx, x, near(x) + 2, r, NEAR_TREE);
  }
  return lay;
}

// ---------------------------------------------------------------- far-shore town

// The street, left to right, repeated along the layer. "space" is an empty
// stretch of quay: the gaps are what keep the skyline calm.
const STREET = [
  "trees", "cottage", "tall", "space", "tower", "trees", "store", "space", "cottage", "church", "trees", "space",
  "tall", "cottage", "trees", "works", "space", "trees", "cottage", "tall", "tall", "space",
];

function paintTown(res) {
  const h = HORIZON - TOWN_TOP + 14;
  const lay = makeLayer(TOWN_W, h, res);
  const { ctx } = lay;
  const r = rng(57);
  const WL = HORIZON - TOWN_TOP; // waterline in layer coordinates
  const base = WL - 14; // top of the quay

  // Lay the street out first: the trees are painted before the buildings
  // so they stand behind them.
  const lots = [];
  let x = 50;
  for (let i = 0; ; i++) {
    const kind = STREET[i % STREET.length];
    if (kind === "space") {
      x += r.range(70, 120);
      continue;
    }
    const w = LOT[kind].width(r);
    if (x + w > TOWN_W - 50) break; // leave a space where the layer repeats
    lots.push({ kind, x, w, seed: 100 + i, wall: WALLS[lots.length % 2] });
    x += w + (kind === "trees" ? -10 : r.range(-2, 8));
  }
  for (const lot of lots) if (lot.kind === "trees") LOT.trees.paint(ctx, lot, base, rng(lot.seed));
  for (const lot of lots) if (lot.kind !== "trees") LOT[lot.kind].paint(ctx, lot, base, rng(lot.seed));

  // The quay along the waterline.
  ctx.fillStyle = QUAY;
  ctx.fillRect(0, base, TOWN_W, h - base);
  return lay;
}

// Plain square windows in rows.
function windows(ctx, x, y, w, cols, rows, size, gapY = 8) {
  ctx.fillStyle = PANE;
  for (let c = 0; c < cols; c++) {
    const cx = x + (w * (c + 0.5)) / cols;
    for (let k = 0; k < rows; k++) ctx.fillRect(cx - size / 2, y + k * (size + gapY), size, size);
  }
}

// A wall leaning a touch to one side, standing on the quay.
function wall(ctx, x, base, w, hgt, lean, fill) {
  flat(ctx, shape.poly([[x, base + 4], [x + lean, base - hgt], [x + w + lean, base - hgt], [x + w, base + 4]]), fill);
}

const LOT = {
  // Round blob trees on short trunks.
  trees: {
    width: (r) => r.range(54, 84),
    paint(ctx, { x, w }, base, r) {
      const n = w > 68 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const s = r.range(15, 23);
        const tx = x + (w * (k + 0.5)) / n + r.range(-4, 4);
        const ty = base - s * r.range(1.15, 1.45);
        ctx.fillStyle = TREE_SHADE;
        ctx.fillRect(tx - 2.5, ty, 5, base - ty + 2);
        cel(ctx, shape.lobes([[tx, ty - s * 0.35, s, s * 0.92], [tx - s * 0.62, ty + s * 0.18, s * 0.66], [tx + s * 0.64, ty + s * 0.2, s * 0.62]]), {
          fill: TREE,
          shade: TREE_SHADE,
          amount: 0.2,
        });
      }
    },
  },
  // A wall, a gable roof and two windows.
  cottage: {
    width: (r) => r.range(60, 78),
    paint(ctx, { x, w, wall: fill }, base, r) {
      const hgt = r.range(30, 38);
      const lean = r.range(-3.5, 3.5);
      const top = base - hgt;
      if (r() < 0.5) flat(ctx, shape.rect(x + w * 0.68 + lean, top - w * 0.36, 9, 20), ROOF, 1);
      wall(ctx, x, base, w, hgt, lean, fill);
      flat(ctx, shape.poly([[x - 5 + lean, top + 1], [x + w * r.range(0.42, 0.58) + lean * 1.6, top - w * r.range(0.4, 0.48)], [x + w + 5 + lean, top + 1]]), ROOF, 3);
      windows(ctx, x + lean * 0.5 + 6, top + 10, w - 12, 2, 1, 11);
    },
  },
  // A tall narrow house: side-on roof, four windows.
  tall: {
    width: (r) => r.range(46, 56),
    paint(ctx, { x, w, wall: fill }, base, r) {
      const hgt = r.range(58, 74);
      const lean = r.range(-4, 4);
      const top = base - hgt;
      const rh = r.range(14, 19);
      wall(ctx, x, base, w, hgt, lean, fill);
      flat(ctx, shape.poly([[x - 4 + lean, top + 1], [x + 7 + lean * 1.3, top - rh], [x + w - 7 + lean * 1.3, top - rh], [x + w + 4 + lean, top + 1]]), ROOF, 3);
      windows(ctx, x + lean * 0.6 + 5, top + 11, w - 10, 2, 2, 10, 10);
    },
  },
  // A long low store with three plain doors.
  store: {
    width: (r) => r.range(120, 138),
    paint(ctx, { x, w, wall: fill }, base, r) {
      const hgt = 36;
      const top = base - hgt;
      wall(ctx, x, base, w, hgt, 0, fill);
      flat(ctx, shape.poly([[x - 4, top + 1], [x + 13, top - 15], [x + w - 13, top - 15], [x + w + 4, top + 1]]), ROOF, 3);
      ctx.fillStyle = PANE;
      for (let k = 0; k < 3; k++) ctx.fillRect(x + (w * (k + 0.5)) / 3 - 9, base - 22, 18, 22);
    },
  },
  // A little church: nave, tower and spire, one round window.
  church: {
    width: () => 84,
    paint(ctx, { x, w, wall: fill }, base, r) {
      const nave = x + 22;
      const nw = w - 22;
      wall(ctx, nave, base, nw, 34, 0, fill);
      flat(ctx, shape.poly([[nave - 3, base - 33], [nave + nw / 2, base - 62], [nave + nw + 5, base - 33]]), ROOF, 3);
      windows(ctx, nave + 12, base - 24, nw - 14, 2, 1, 10);
      wall(ctx, x, base, 26, 78, 1, fill);
      flat(ctx, shape.poly([[x - 1, base - 77], [x + 15.5, base - 128], [x + 29, base - 77]]), ROOF, 2.5);
      ctx.fillStyle = PANE;
      ctx.beginPath();
      ctx.arc(x + 14, base - 56, 5.5, 0, TAU);
      ctx.fill();
    },
  },
  // A water tower: tank, cap, two legs and a brace.
  tower: {
    width: () => 50,
    paint(ctx, { x, wall: fill }, base) {
      ctx.strokeStyle = ROOF;
      ctx.lineCap = "round";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(x + 5, base + 2);
      ctx.lineTo(x + 12, base - 62);
      ctx.moveTo(x + 45, base + 2);
      ctx.lineTo(x + 38, base - 62);
      ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + 8, base - 22);
      ctx.lineTo(x + 40, base - 50);
      ctx.moveTo(x + 42, base - 22);
      ctx.lineTo(x + 10, base - 50);
      ctx.stroke();
      flat(ctx, shape.round(x + 1, base - 98, 48, 40, 7), fill, 0);
      ctx.fillStyle = ROOF;
      ctx.fillRect(x + 1, base - 80, 48, 4);
      flat(ctx, shape.poly([[x - 3, base - 97], [x + 25, base - 122], [x + 53, base - 97]]), ROOF, 3);
    },
  },
  // The works: a long wall, a row of windows and the one smoking chimney.
  works: {
    width: () => 132,
    paint(ctx, { x, w, wall: fill }, base) {
      const cx = x + w - 20;
      flat(ctx, shape.poly([[cx - 8, base], [cx - 5.5, base - 112], [cx + 5.5, base - 112], [cx + 8, base]]), ROOF, 1.5);
      ctx.fillStyle = SMOKE;
      for (const [dx, dy, rad] of [[4, -124, 8], [17, -139, 11], [36, -152, 15]]) {
        ctx.beginPath();
        ctx.arc(cx + dx, base + dy, rad, 0, TAU);
        ctx.fill();
      }
      wall(ctx, x, base, w - 34, 42, 0, fill);
      flat(ctx, shape.rect(x - 4, base - 46, w - 26, 7), ROOF, 1.5);
      windows(ctx, x + 6, base - 30, w - 46, 4, 1, 11);
    },
  },
};

// ---------------------------------------------------------------- river bands

function paintBand(res, { top, bottom, parallax, fill, swell, waves: [cell, len, lw], seed }) {
  // A band with a swell has a rolling top edge. It stays above `top`, over
  // the band behind, so no gap can open between the two.
  const lip = swell ? Math.ceil(swell * 2) + 4 : 0;
  const h = bottom - top + lip;
  const lay = makeLayer(BAND_W, h, res);
  const { ctx } = lay;
  const r = rng(seed * 31);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= BAND_W; x += 8) {
    ctx.lineTo(x, swell ? lip - 2 - swell * (1 + periodic(x, BAND_W, [[0.65, 5, seed], [0.35, 9, seed * 2.3]])) : 0);
  }
  ctx.lineTo(BAND_W, h);
  ctx.closePath();
  ctx.fill();
  if (top === HORIZON) {
    // The far shore mirrored in the water: a dark line under the quay and a
    // few broken streaks below it.
    ctx.fillStyle = MIRROR;
    ctx.fillRect(0, 0, BAND_W, 3);
    ctx.lineCap = "round";
    for (let x = 40; x < BAND_W - 160; x += r.range(150, 260)) {
      const light = r() < 0.5;
      ctx.strokeStyle = light ? GLINT : MIRROR;
      ctx.lineWidth = 3;
      ctx.beginPath();
      const y = r.range(9, 17);
      const w = r.range(44, 110);
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.stroke();
    }
  }
  // Sparse paper wave dashes, in two loose rows (below the mirrored shore
  // on the far band).
  const rows = 2;
  const clear = top === HORIZON ? 22 : 8;
  const room = Math.min(bottom, WATER + 8) - top - clear - 12; // the next band's edge rolls over the last 12 px
  for (let row = 0; row < rows; row++) {
    const y0 = lip + clear + (room * (row + 0.5)) / rows;
    const n = Math.floor(BAND_W / cell);
    for (let k = 0; k < n; k++) {
      if (r() < 0.3) continue;
      const s = r.range(0.75, 1.25);
      const x = (k + 0.15 + (row % 2) * 0.45 + r() * 0.3) * cell;
      const y = y0 + r.range(-3, 3);
      if (x + len * s < BAND_W - 8) dash(ctx, x, y, len * s, lw, C.paper);
    }
  }
  return { ...lay, top: top - lip, parallax };
}

// ---------------------------------------------------------------- distant boats

function paintBoat(res) {
  // A little sidewheeler crossing the river far away, bow to the right: a
  // two-tone silhouette, as quiet as the town behind it. A pale cabin with
  // its pilot house on a dark hull, a dark paddle box and two dark stacks;
  // no windows, rails or flags.
  const lay = makeLayer(200, 120, res);
  const { ctx } = lay;
  ctx.translate(10, 10);
  // Its reflection.
  ctx.fillStyle = MIRROR;
  ctx.fillRect(26, 102, 132, 3);
  // Smoke trailing aft of the two stacks.
  ctx.fillStyle = SMOKE;
  for (const [x, y, rad] of [[110, 13, 6], [95, 7, 8], [76, 3, 10]]) {
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, TAU);
    ctx.fill();
  }
  for (const sx of [112, 130]) {
    flat(ctx, shape.rect(sx, 24, 9, 38), BOAT_DARK, 1);
    flat(ctx, shape.rect(sx - 2, 22, 13, 4), BOAT_DARK, 1);
  }
  flat(ctx, shape.round(34, 58, 122, 28, 3), BOAT_LIGHT, 1.5);
  flat(ctx, shape.round(52, 42, 36, 20, 3), BOAT_LIGHT, 1.5);
  flat(ctx, shape.poly([[8, 84], [184, 82], [170, 100], [22, 100]]), BOAT_DARK, 2);
  ctx.beginPath();
  ctx.arc(84, 90, 26, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = BOAT_DARK;
  ctx.fill();
  return lay;
}

function paintSail(res) {
  const lay = makeLayer(90, 110, res);
  const { ctx } = lay;
  const dark = BOAT_DARK;
  ctx.fillStyle = MIRROR;
  ctx.fillRect(20, 99, 46, 3);
  ctx.fillStyle = dark;
  ctx.fillRect(41, 8, 3, 78);
  flat(ctx, shape.poly([[47, 8], [78, 80], [47, 80]]), SAIL, 1.5);
  flat(ctx, shape.poly([[38, 20], [38, 80], [14, 80]]), BOAT_LIGHT, 1.5);
  flat(ctx, shape.poly([[6, 86], [84, 86], [72, 98], [18, 98]]), dark, 2);
  return lay;
}

// ---------------------------------------------------------------- foreground

function paintFront(res) {
  // Mooring posts in the very front: dark silhouettes framing the view. They
  // stand in the near water, below everything that is played on.
  const lay = makeLayer(FRONT_W, H - FRONT_TOP, res);
  const { ctx } = lay;
  const r = rng(91);
  const h = lay.h;
  for (let x = 300; x < FRONT_W - 200; x += r.range(900, 1400)) {
    const top = r.range(66, 80);
    if (r() < 0.5) post(ctx, x - 62, top + r.range(26, 36), 40, h, false);
    post(ctx, x, top, 50, h, true);
  }
  return lay;
}

// A fat round post: a dark cylinder with a lit side, a pale top, a rope
// band and (on the big ones) a mooring line sagging away into the water.
function post(ctx, x, top, pw, h, line) {
  const ry = pw * 0.12;
  const cx = x + pw / 2;
  if (line) {
    ctx.strokeStyle = POST;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x + pw - 4, top + pw * 0.58);
    ctx.bezierCurveTo(x + pw + 30, top + pw * 0.58 + 8, x + pw + 52, top + pw + 26, x + pw + 58, h + 8);
    ctx.stroke();
  }
  const body = new Path2D();
  body.moveTo(x, h + 4);
  body.lineTo(x, top);
  body.ellipse(cx, top, pw / 2, ry, 0, Math.PI, 0);
  body.lineTo(x + pw, h + 4);
  body.closePath();
  ctx.fillStyle = POST;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = POST_LIT;
  ctx.fillRect(x, top - ry - 2, pw * 0.36, h);
  ctx.restore();
  // Rope band: three turns.
  ctx.strokeStyle = POST_TRIM;
  ctx.lineWidth = pw * 0.1;
  ctx.lineCap = "round";
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    ctx.ellipse(cx, top + pw * (0.42 + k * 0.15), pw / 2 + 1.5, ry, 0, Math.PI - 0.12, 0.12, true);
    ctx.stroke();
  }
  // The lit end grain.
  ctx.fillStyle = POST_TRIM;
  ctx.beginPath();
  ctx.ellipse(cx, top, pw / 2 - 3.5, ry - 1.5, 0, 0, TAU);
  ctx.fill();
}

// ---------------------------------------------------------------- per-frame drawing

export function drawBackground(ctx, camX, g) {
  if (!L) paintAll();
  readGrid(ctx);
  ctx.drawImage(L.sky.canvas, 0, 0, W, L.sky.h);
  drawClouds(ctx, camX, g);
  tile(ctx, L.hills, camX * 0.05, HILLS_TOP);
  tile(ctx, L.town, camX * 0.12, TOWN_TOP);
  tile(ctx, L.bands[0], camX * L.bands[0].parallax, L.bands[0].top);

  // Distant boats on the far water.
  const bx = ((900 - camX * 0.16 + g.time * 14) % 2600 + 2600) % 2600 - 400;
  ctx.drawImage(L.boat.canvas, bx, HORIZON - 84 + 26 + Math.sin(g.time * 1.4) * 1.5, 150, 90);
  const sx = ((2100 - camX * 0.2 - g.time * 9) % 3000 + 3000) % 3000 - 300;
  ctx.drawImage(L.sail.canvas, sx, HORIZON - 40 + Math.sin(g.time * 1.1) * 1.5, 54, 66);

  tile(ctx, L.bands[1], camX * L.bands[1].parallax, L.bands[1].top);
  tile(ctx, L.bands[2], camX * L.bands[2].parallax, L.bands[2].top);
  drawGulls(ctx, camX, g);
}

function drawGulls(ctx, camX, g) {
  for (let i = 0; i < 3; i++) {
    const x = ((i * 520 + 200 - camX * 0.3 + g.time * (26 + i * 6)) % (W + 300) + W + 300) % (W + 300) - 150;
    const y = 120 + i * 46 + Math.sin(g.time * 0.7 + i * 2) * 14;
    gull(ctx, x, y, 0.9 + i * 0.14, Math.sin(g.time * 7 + i * 1.7), true);
  }
}

// A seagull in flight, flying right: a plump paper bird with grey wings and
// dark wing tips. flap is -1..1 (wings down..up). `far` draws the backdrop
// version for the sky (flat tones, no line); without it the gull is a
// playfield thing, the same shapes under one ink outline.
export function gull(ctx, x, y, s, flap, far = false) {
  const look = far ? SKY_GULL : INK_GULL;
  const lw = LINE.small / s; // the same width on screen at any size
  const body = birdPath();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (look.line) {
    // One outline round the whole bird: every part is stroked at twice the
    // width before any part is filled. The fills then cover the inner half
    // of each stroke, and every line that would cross another part.
    ctx.strokeStyle = look.line;
    ctx.lineWidth = lw * 2;
    traceWing(ctx, FAR_WING, flap);
    ctx.stroke();
    ctx.stroke(body);
    traceWing(ctx, NEAR_WING, flap);
    ctx.stroke();
  }
  wing(ctx, FAR_WING, flap, look.farWing, look, lw);
  // The beak, behind the head so the head stays round. A stroke of its own
  // colour rounds its corners.
  ctx.fillStyle = look.beak;
  ctx.strokeStyle = look.beak;
  ctx.lineWidth = far ? 0.8 : 1.6;
  ctx.beginPath();
  ctx.moveTo(13, -2.7 - look.gape);
  ctx.lineTo(22.2, -2.6);
  ctx.lineTo(13, -2.7 + look.gape);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // The body, with one shadow crescent along its lower right. (Shaded by
  // hand: cel() keeps a margin from the lit edge that is too wide for a
  // shape this small.)
  ctx.fillStyle = look.belly;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  const [sx, sy] = shadowDir(ctx);
  ctx.translate(-sx * 2.2, -sy * 2.2);
  ctx.fillStyle = look.body;
  ctx.fill(body);
  ctx.restore();
  if (!far) {
    ctx.fillStyle = look.tip;
    ctx.beginPath();
    ctx.arc(11.8, -4.4, 1.5, 0, TAU); // the eye
    ctx.fill();
  }
  wing(ctx, NEAR_WING, flap, look.wing, look, lw);
  ctx.restore();
}

// Body and head as one silhouette: a teardrop running back to a blunt tail,
// and a ball on its front. Both are wound the same way, so the fill covers
// the part where they overlap.
let bird = null;
function birdPath() {
  if (bird) return bird;
  bird = new Path2D();
  bird.moveTo(-19.5, 1.1);
  bird.bezierCurveTo(-12, -1.6, -6, -4.6, 0, -4.6);
  bird.bezierCurveTo(6.5, -4.6, 11, -1.5, 11, 2.2);
  bird.bezierCurveTo(11, 6, 6, 8.6, -0.5, 8.6);
  bird.bezierCurveTo(-7, 8.6, -13, 6.6, -19.2, 3.7);
  bird.closePath();
  bird.moveTo(15.4, -3);
  bird.arc(10, -3, 5.4, 0, TAU);
  return bird;
}

// The two wings: the shoulder (x, y) when the wing is raised, how far it
// tucks down into the body in mid-stroke, the wing's length, and how many
// degrees it swings ahead of the other wing at the top and bottom of the
// stroke. The far wing hides behind the near one in mid-stroke and opens
// away from it as the pair rises, into a V.
const NEAR_WING = { x: 0.5, y: 0.5, tuck: 1.2, len: 25, open: 0 };
const FAR_WING = { x: 3.5, y: -0.5, tuck: 1.7, len: 21, open: 22 };
const WING_LEAN = 30; // how far back from upright a raised wing leans, degrees
const WING_TIP = 0.74; // the dark tip starts this far along the wing

// Move the context into a wing's own frame: the shoulder at the origin, +x
// along the wing, +y toward its leading edge. Returns the wing's length as
// drawn. A wing swings between up and down through "straight back", where
// it is shortest: seen from the side, a wing in mid-stroke points at the
// viewer. The caller saves and restores.
function wingFrame(ctx, w, flap) {
  const up = Math.min(1, Math.abs(flap));
  const back = ((WING_LEAN + (90 - WING_LEAN) * (1 - up) - w.open * up * up) * Math.PI) / 180; // from upright toward the tail
  ctx.translate(w.x, w.y + w.tuck * (1 - up));
  if (flap < 0) ctx.scale(1, -1); // the down stroke is the up stroke mirrored
  ctx.rotate(-Math.PI / 2 - back);
  return w.len * (0.56 + 0.44 * up);
}

// Trace a wing in its own frame: a leaf with a round root on the shoulder
// (no straight base to show as a line across the body), widest a third of
// the way out, its tip swept back as the wing opens.
function leaf(ctx, len, flap) {
  const up = Math.min(1, Math.abs(flap));
  const k = 0.78 + 0.22 * up; // slimmer in mid-stroke
  const root = 3.8 * k;
  const wide = 5.4 * k;
  const slim = 2.4 * k;
  const sweep = 0.22 * len * up;
  ctx.beginPath();
  ctx.moveTo(0, root);
  ctx.bezierCurveTo(len * 0.3, wide - sweep * 0.1, len * 0.78, slim - sweep * 0.62, len, -sweep);
  ctx.bezierCurveTo(len * 0.78, -slim - sweep * 0.62, len * 0.3, -wide - sweep * 0.1, 0, -root);
  ctx.arc(0, 0, root, -Math.PI / 2, Math.PI / 2, true);
  ctx.closePath();
}

// Leave a wing's outline on the current path, for the caller to stroke.
function traceWing(ctx, w, flap) {
  ctx.save();
  leaf(ctx, wingFrame(ctx, w, flap), flap);
  ctx.restore();
}

// Fill one wing: the leaf in its own tone, the tip dark.
function wing(ctx, w, flap, fill, look, lw) {
  ctx.save();
  const len = wingFrame(ctx, w, flap);
  leaf(ctx, len, flap);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = look.tip;
  ctx.fillRect(len * WING_TIP, -16, len, 32);
  ctx.restore();
  if (look.line) {
    // The tip and the outline round it are the same ink. Run the line along
    // the tip's edge once more, or the wing's own tone shows between the
    // two as a hairline.
    ctx.beginPath();
    ctx.rect(len * WING_TIP, -16, len, 32);
    ctx.clip();
    leaf(ctx, len, flap);
    ctx.strokeStyle = look.tip;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  ctx.restore();
}

// Trace a rolling water line across the screen onto the current path.
function swellLine(ctx, y0, wx0, a1, k1, p1, a2, k2, p2) {
  for (let sx = -16; sx <= W + 16; sx += 16) {
    const wx = sx + wx0;
    const y = y0 + Math.sin(wx * k1 + p1) * a1 + Math.sin(wx * k2 + p2) * a2;
    if (sx === -16) ctx.moveTo(sx, y);
    else ctx.lineTo(sx, y);
  }
}

// ---------------------------------------------------------------- shallows

// A sand bar 30 px under the water line, where a missed jump wades instead
// of falling: wet sand seen through clear water. The bar's top is a pale
// band with a soft wavy edge, a step darker where it goes down into the
// deep; its ends slope away under the water. The water over it is a light,
// see-through strip in place of the dark near water, so the legs of a
// wading hero and the feet of the floats show through it, tinted.
const SHOAL = {
  depth: 30, // the sand's top below the water line
  shoulder: 30, // how far each end slopes away past the bar's edge
  wet: 15, // depth of the pale band before the sand turns darker
  sand: tone(4.3),
  wetSand: tone(3.85),
  water: tone(3.95), // the clear water, laid over everything in it
  clear: 0.5, // its opacity
  ripple: 120, // spacing of the ripples on it
  ripples: tone(4.6),
};

// The clear water (where the near water is left out) and the sand, in
// screen space. The clear water's top is the near water's own swell line
// (see drawForeground), so the two meet without a seam.
function shoalShapes(s, camX, t) {
  const Y = s.y ?? WATER;
  const x0 = s.x - camX;
  const x1 = x0 + s.w;
  const sh = SHOAL.shoulder;
  const top = Y + SHOAL.depth;
  const foot = WATER + 78; // under the deep band's top edge, which hides it
  const sand = new Path2D();
  sand.moveTo(x0 - sh, foot);
  sand.bezierCurveTo(x0 - sh * 0.55, foot - 6, x0 - sh * 0.45, top, x0, top);
  // A soft wavy top, fixed to the level so it does not swim.
  for (let x = x0 + 10; x < x1 - 4; x += 10) sand.lineTo(x, top + Math.sin((x + camX) * 0.07) * 1.3);
  sand.lineTo(x1, top);
  sand.bezierCurveTo(x1 + sh * 0.45, top, x1 + sh * 0.55, foot - 6, x1 + sh, foot);
  sand.closePath();
  const water = new Path2D();
  const xa = x0 - sh * 0.6;
  const xb = x1 + sh * 0.6;
  const surf = (x) => nearSwell(x, camX, t) - 1;
  water.moveTo(xa, surf(xa));
  for (let x = xa + 8; x < xb; x += 8) water.lineTo(x, surf(x));
  water.lineTo(xb, surf(xb));
  water.quadraticCurveTo(x1 + sh * 0.75, top + 10, x1 + sh + 2, foot);
  water.lineTo(x0 - sh - 2, foot);
  water.quadraticCurveTo(x0 - sh * 0.75, top + 10, xa, surf(xa));
  water.closePath();
  return { sand, water, x0, x1, top };
}

// The near water's top edge at screen x: the swell line drawForeground
// fills from and rims (keep the numbers in step with it).
function nearSwell(sx, camX, t) {
  const wx = sx + camX;
  return WATER + 8 + Math.sin(wx * 0.03 + t * 3) * 2.5 + Math.sin(wx * 0.011 - t * 1.7) * 1.5;
}

// Paint sand bars ({ x, w, y }, y the water line), shifted left by camX:
// the foreground passes the camera; a caller already in level coordinates
// passes 0.
export function paintShallows(ctx, bars, camX, g) {
  const t = g?.time ?? 0;
  for (const s of bars) {
    const { sand, water, x0, x1, top } = shoalShapes(s, camX, t);
    ctx.save();
    ctx.fillStyle = SHOAL.sand;
    ctx.fill(sand);
    ctx.clip(sand);
    ctx.fillStyle = SHOAL.wetSand;
    ctx.beginPath();
    ctx.moveTo(x0 - SHOAL.shoulder - 10, top + SHOAL.wet + 4);
    for (let x = x0 - SHOAL.shoulder; x <= x1 + SHOAL.shoulder + 10; x += 12) ctx.lineTo(x, top + SHOAL.wet + Math.sin((x + camX) * 0.05 + 1) * 2.5);
    ctx.lineTo(x1 + SHOAL.shoulder + 10, H);
    ctx.lineTo(x0 - SHOAL.shoulder - 10, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= SHOAL.clear;
    ctx.fillStyle = SHOAL.water;
    ctx.fill(water);
    ctx.restore();
    // A few short ripples on the clear water, drifting like the waves
    // around them: short, so no paper line runs along the bar.
    ctx.save();
    ctx.clip(water);
    const sp = SHOAL.ripple;
    const off = camX + t * 16;
    const first = Math.floor((x0 - 40 + off) / sp);
    for (let cell = first; cell * sp - off < x1 + 40; cell++) {
      const h = hash(cell, 7);
      if (h < 0.3) continue;
      dash(ctx, cell * sp - off + h * sp * 0.5, WATER + 18 + (h - 0.5) * 6, 16 + h * 12, 2.6, SHOAL.ripples);
    }
    ctx.restore();
  }
}

// The near water, in front of the playfield. `shallows` (optional) lists the
// sand bars ({ x, w, y } in level coordinates, y the water line) to show
// through it: the dark water is left out over each one and the sand bar
// and its clear water are painted there instead, behind the mooring posts.
export function drawForeground(ctx, camX, g, shallows = null) {
  if (!L) paintAll();
  readGrid(ctx);
  const t = g.time;
  const bars = shallows?.length ? shallows : null;
  ctx.save();
  ctx.lineJoin = "round";
  if (bars) {
    // Everything but the clear water over the sand bars.
    const keep = new Path2D();
    keep.rect(-100, -100, W + 200, H + 200);
    for (const s of bars) keep.addPath(shoalShapes(s, camX, t).water);
    ctx.save();
    ctx.clip(keep, "evenodd");
  }
  // Near water: a dark flat band in front of the hulls, barrels and pilings
  // that stand in it, and a deeper band along the bottom of the frame.
  ctx.fillStyle = NEAR_WATER;
  ctx.beginPath();
  swellLine(ctx, WATER + 8, camX, 2.5, 0.03, t * 3, 1.5, 0.011, -t * 1.7);
  ctx.lineTo(W + 16, H);
  ctx.lineTo(-16, H);
  ctx.closePath();
  ctx.fill();
  // A few crisp wave lines, drifting past faster than the camera. The top
  // row lies over the sand bars' depth, so it is left out there too.
  const waves = (row) => {
    const y0 = WATER + 36 + row * 36;
    const sp = 230 + row * 50;
    const off = camX * (1 + row * 0.08) + t * 16 * (row + 1);
    const first = Math.floor(off / sp) - 1;
    for (let cell = first; cell < first + W / sp + 3; cell++) {
      const hsh = hash(cell, row);
      if (hsh < 0.25) continue;
      const len = (44 + row * 14) * (0.7 + hsh * 0.6);
      dash(ctx, cell * sp - off + hsh * sp * 0.6, y0 + (hsh - 0.5) * 10, len, 3.6 + row * 0.5, NEAR_WAVES[row]);
    }
  };
  waves(0);
  if (bars) {
    ctx.restore();
    paintShallows(ctx, bars, camX, g);
  }
  ctx.fillStyle = DEEP_WATER;
  ctx.beginPath();
  swellLine(ctx, WATER + 66, camX * 1.2, 4, 0.016, t * 1.9, 2, 0.007, -t * 1.1);
  ctx.lineTo(W + 16, H);
  ctx.lineTo(-16, H);
  ctx.closePath();
  ctx.fill();
  for (let row = 1; row < 3; row++) waves(row);
  // The rim of the near water: one quiet line, lighter than the river
  // behind it. Not paper: an unbroken paper line reads as a ledge to land on,
  // and this one runs under every gap and every raft.
  ctx.strokeStyle = NEAR_RIM;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  swellLine(ctx, WATER + 8, camX, 2.5, 0.03, t * 3, 1.5, 0.011, -t * 1.7);
  ctx.stroke();
  ctx.restore();
  tile(ctx, L.front, camX * 1.35, FRONT_TOP);
}

// No-op, kept for the call site in game.js: the frame used to get a blotchy
// paper-and-watercolor overlay here. The cel style has no paper finish; the
// only finish over the picture is the subtle film layer (art/film.js).
export function drawPaperFinish(ctx) {}
