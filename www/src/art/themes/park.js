// Jubilee Pier: the grand finale, a sunny seaside fair.
//
// Back to front: a bright sky with a big sun and two clouds, a Ferris wheel
// turning slowly, a coaster hill and a big top, a few stalls along the quay,
// bunting across the top of the frame, the sea; then the boardwalk the hero
// runs on; and in front of it the near water and a low railing. The Captain
// thunders along the waterline in a coaster train.
//
// The rules are the River's (see ../scenery.js and ../../entities/dock.js):
//   Backdrop   Flat, pale, outline-free shapes of two or three tones, each
//              layer a little darker than the one behind it, nothing darker
//              than ash behind the play band, and no long paper line.
//   Playfield  A paper top means "land here": every platform is a paper
//              tread over a darker face inside one ink outline. Round bulbs
//              are the pier's own mark.
//   Dressing   Quieter than anything you can touch: see QUIET.
import { PALETTE as C } from "../palette.js";
import { CONFIG } from "../../config.js";
import { TAU, LINE, rng, makeLayer, layerRes, cached, shape, cel, shapeCel, ink, inkBehind, rope, piling, tone } from "../ink.js";
import { star } from "../draw.js";
import { registerChaser } from "../../entities/chasers.js";
import { Chaser, captain } from "../../entities/chaser.js";
import { W, H, tile, periodic, paintSky, paintCloud } from "./common.js";

const WATER = CONFIG.waterY;
const SHORE = 462; // top of the quay the fair stands on

// The value plan, far to near. tone(): 5 paper, 4 silver, 3 ash, 2 slate.
const SKY = [[0, tone(4.3)], [0.32, tone(4.62)], [0.64, C.paper], [1, C.paper]];
const SUN = { x: 1040, y: 142, r: 66 };
const CLOUD_BELLY = tone(4.3);
// The wheel is the farthest thing and so the palest: a ghost of a wheel.
const WHEEL = { x: 640, y: 210, r: 160, span: 2600, parallax: 0.04, fill: tone(4.42), floor: tone(4.28) };
const FAR = { w: 3000, top: 200, parallax: 0.12 };
const HILL = { fill: tone(4.12), trestle: tone(4.0), track: tone(3.95) }; // the coaster
const TENT = { stripes: [tone(4.62), tone(4.28)], trim: tone(3.98) };
// The midway: four pieces in a long strip, bunched so that a good stretch
// of every lap is bare quay under open sky.
const MID = { w: 4400, top: 170, parallax: 0.3 };
// Three tones a stall: a pale wall, a dark stripe (the awning's, and the
// shade inside the booth) and a light stripe.
const STALL = { wall: tone(4.45), dark: tone(3.9), light: tone(4.58) };
const HELTER = tone(4.1); // the slide winding round the helter-skelter
const QUAY = tone(3.3);
const MIRROR = tone(3.5); // the quay mirrored in the water
const FLAGS = [C.silver, tone(3.6)]; // the bunting
const SEA_W = 1600;
const SEA = [
  // top, bottom, parallax; fill; swell: height of the rolling top edge;
  // wave: [cell width, length, line width] of the paper wave dashes.
  { top: SHORE + 14, bottom: 560, parallax: 0.45, fill: tone(3.8), swell: 0, wave: [230, 22, 2.6], seed: 5 },
  { top: 560, bottom: H, parallax: 1, fill: tone(3.55), swell: 3.5, wave: [320, 36, 3.4], seed: 9 },
];
const NEAR_WATER = [tone(2.35), tone(1.75)]; // in front of the pilings, and along the bottom of the frame
const NEAR_WAVES = [tone(3.4), tone(2.85)];
const NEAR_RIM = tone(3.9); // lighter than the sea behind it, well short of paper
const FRONT = { w: 1280, top: 630, parallax: 1.35 };

let L = null;

function paintAll() {
  const res = layerRes();
  L = {
    sky: paintSky(res, SHORE + 20, SKY, 0, paintSun),
    clouds: [311, 317].map((seed) => paintCloud(res, seed, { belly: CLOUD_BELLY, ink: null })),
    far: paintFar(res),
    mid: paintMidway(res),
    bunting: paintBunting(res),
    sea: SEA.map((band) => paintSea(res, band)),
    front: paintFront(res),
  };
}

// ---------------------------------------------------------------- helpers

const hash = (n, k) => Math.abs(Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1;

function dot(ctx, x, y, r, color = C.ink) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function stroke(ctx, pts, w, color = C.ink) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

// A flat backdrop shape with softly rounded corners: the fill plus a stroke
// of the same colour, `round` px wide each side.
function flat(ctx, path, color, round = 1.5) {
  ctx.fillStyle = color;
  ctx.fill(path);
  if (!round) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = round * 2;
  ctx.lineJoin = "round";
  ctx.stroke(path);
}

// A round-topped opening `h` tall and `hw` to each side, standing on `base`.
function archway(x, base, hw, h) {
  const p = new Path2D();
  p.moveTo(x - hw, base);
  p.lineTo(x - hw, base - h + hw);
  p.arc(x, base - h + hw, hw, Math.PI, 0);
  p.lineTo(x + hw, base);
  p.closePath();
  return p;
}

// One wave dash: a short arched mark, thick in the middle and tapering to
// both tips.
function dash(ctx, x, y, len, lw, color) {
  const rise = len * 0.18;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = lw * 0.4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + len / 2, y - rise - lw * 0.6, x + len, y);
  ctx.quadraticCurveTo(x + len / 2, y - rise + lw * 0.6, x, y);
  ctx.closePath();
  ctx.fill();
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

// ---------------------------------------------------------------- sky

// The sun: a big paper disc in a ring of fat rays.
function paintSun(ctx) {
  const { x, y, r } = SUN;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU + 0.26;
    stroke(ctx, [[x + Math.cos(a) * (r + 20), y + Math.sin(a) * (r + 20)], [x + Math.cos(a) * (r + 34), y + Math.sin(a) * (r + 34)]], 11, C.paper);
  }
  dot(ctx, x, y, r, C.paper);
}

// Two clouds on screen, drifting slowly and squashing on the beat. A level
// opens with one on the left and one coming in past the sun on the right.
function drawClouds(ctx, camX, g) {
  const span = 1020;
  const off = camX * 0.03 + g.time * 5;
  const first = Math.floor(off / span);
  const k = 1 + (g.beat ?? 0) * 0.04;
  for (let cell = first - 1; cell < first + 3; cell++) {
    const sc = 0.62 + hash(cell, 2) * 0.26;
    const cl = L.clouds[((cell % 2) + 2) % 2];
    ctx.save();
    ctx.translate(cell * span - off + 190 + hash(cell, 1) * 90, 150 + hash(cell, 3) * 70);
    ctx.scale(sc * k, sc / k);
    ctx.drawImage(cl.canvas, -220, -158, cl.w, cl.h);
    ctx.restore();
  }
}

// Strings of big flags across the top of the frame: two swags, eight flags
// each. Never ink, and never below y = 110.
function paintBunting(res) {
  const span = 640;
  const lay = makeLayer(span * 2, 116, res);
  const { ctx } = lay;
  for (let s = 0; s < 2; s++) {
    const at = (u) => [(s + u) * span, -6 + 4 * u * (1 - u) * (52 + s * 10)];
    const string = [];
    for (let i = 0; i <= 24; i++) string.push(at(i / 24));
    stroke(ctx, string, 2.5, FLAGS[1]);
    for (let k = 0; k < 8; k++) {
      const u = (k + 0.5) / 8;
      const [xa, ya] = at(u - 0.034);
      const [xb, yb] = at(u + 0.034);
      flat(ctx, shape.poly([[xa, ya], [xb, yb], [(xa + xb) / 2, (ya + yb) / 2 + 46]]), FLAGS[(k + s) % 2], 2);
    }
  }
  return lay;
}

// ---------------------------------------------------------------- Ferris wheel

// The wheel: a rim, eight spokes and a hub, painted once and turned.
function paintWheel(ctx) {
  const { r } = WHEEL;
  for (let k = 0; k < 4; k++) {
    const a = (k / 8) * TAU;
    stroke(ctx, [[-Math.cos(a) * r, -Math.sin(a) * r], [Math.cos(a) * r, Math.sin(a) * r]], 4, WHEEL.fill);
  }
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.stroke();
  dot(ctx, 0, 0, 16, WHEEL.fill);
}

// A round cabin, hung from the point it is drawn at.
function paintCabin(ctx) {
  ctx.fillStyle = WHEEL.floor;
  ctx.fillRect(-1.5, 0, 3, 10);
  const ball = shape.oval(0, 22, 13.5);
  ctx.fillStyle = WHEEL.fill;
  ctx.fill(ball);
  ctx.clip(ball);
  ctx.fillStyle = WHEEL.floor;
  ctx.fillRect(-18, 24, 36, 16);
}

function drawWheel(ctx, camX, g) {
  const { r, y: cy, span } = WHEEL;
  // One wheel every `span`; the next one comes round well off screen.
  const cx = ((((WHEEL.x - camX * WHEEL.parallax + 400) % span) + span) % span) - 400;
  if (cx < -r - 30 || cx > W + r + 30) return;
  // Two legs down to the ground.
  stroke(ctx, [[cx - 96, SHORE + 8], [cx, cy], [cx + 96, SHORE + 8]], 8, WHEEL.fill);
  const spin = g.time * 0.12;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(spin);
  stamp(ctx, `pk:wheel:${r}`, r * 2 + 24, r * 2 + 24, r + 12, r + 12, 0, 0, paintWheel);
  ctx.restore();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + spin;
    stamp(ctx, "pk:cabin:2", 36, 40, 18, 2, cx + Math.cos(a) * r, cy + Math.sin(a) * r, paintCabin);
  }
}

// ---------------------------------------------------------------- far: coaster hill and big top

function paintFar(res) {
  const bottom = SHORE + 16;
  const lay = makeLayer(FAR.w, bottom - FAR.top, res);
  const { ctx } = lay;
  ctx.translate(0, -FAR.top);
  // The coaster: one pale band under a rolling track, with a hint of trestle.
  const track = (x) => 356 + periodic(x, FAR.w, [[62, 3, 0.4], [20, 7, 1.9]]);
  const line = [];
  for (let x = -10; x <= FAR.w + 10; x += 10) line.push([x, track(x) + 2]);
  flat(ctx, shape.poly([[-10, bottom], ...line, [FAR.w + 10, bottom]]), HILL.fill, 0);
  ctx.fillStyle = HILL.trestle;
  for (let x = 30; x < FAR.w; x += 75) ctx.fillRect(x - 2, track(x), 4, bottom - track(x));
  stroke(ctx, line, 9, HILL.track);
  for (const x of [830, 2330]) bigTop(ctx, x, bottom);
  return lay;
}

// The big top: broad pale stripes, a scalloped eave, a door and a pennant.
function bigTop(ctx, x, base) {
  const w = 330;
  const n = 7; // stripes
  const eave = base - 78;
  const peak = base - 214;
  const tent = new Path2D();
  tent.moveTo(x - w / 2, base);
  tent.lineTo(x - w / 2, eave);
  tent.quadraticCurveTo(x - w * 0.18, eave - 40, x - 7, peak);
  tent.lineTo(x + 7, peak);
  tent.quadraticCurveTo(x + w * 0.18, eave - 40, x + w / 2, eave);
  tent.lineTo(x + w / 2, base);
  tent.closePath();
  ctx.fillStyle = TENT.trim;
  ctx.fillRect(x - 1.5, peak - 34, 3, 36);
  flat(ctx, shape.poly([[x, peak - 34], [x + 30, peak - 25], [x, peak - 16]]), TENT.trim);
  ctx.save();
  ctx.clip(tent);
  ctx.fillStyle = TENT.stripes[0];
  ctx.fillRect(x - w / 2, peak, w, base - peak);
  for (let k = 1; k < n; k += 2) {
    const xl = x - w / 2 + (k * w) / n;
    const xr = xl + w / n;
    flat(ctx, shape.poly([[x - 7 + (14 * k) / n, peak], [xl, eave], [xl, base], [xr, base], [xr, eave], [x - 7 + (14 * (k + 1)) / n, peak]]), TENT.stripes[1], 0);
  }
  ctx.restore();
  ctx.fillStyle = TENT.trim;
  ctx.beginPath();
  for (let k = 0; k < n; k++) {
    const sx = x - w / 2 + ((k + 0.5) * w) / n;
    ctx.moveTo(sx + w / n / 2, eave);
    ctx.arc(sx, eave, w / n / 2, 0, Math.PI);
  }
  ctx.fill();
  ctx.fill(archway(x, base, 22, 58));
}

// ---------------------------------------------------------------- mid: stalls on the quay

function paintMidway(res) {
  const lay = makeLayer(MID.w, SHORE + 14 - MID.top, res);
  const { ctx } = lay;
  ctx.translate(0, -MID.top);
  // Four pieces with long stretches of bare quay between them: never more
  // than two on screen, none behind the hero two thirds of the time, and a
  // stretch of open sky early in every level. The helter-skelter is placed
  // so that, over a level's length, it never passes in front of a big top
  // (the two tall striped cones would stack up behind the hero).
  stall(ctx, 140, 216, 5);
  stall(ctx, 760, 186, 4);
  helter(ctx, 3000);
  stall(ctx, 3700, 216, 5);
  ctx.fillStyle = QUAY;
  ctx.fillRect(0, SHORE, MID.w, 14);
  return lay;
}

// A stall, in three tones: a pale wall with the dark shade of the booth
// inside it, a counter in the wall's own tone, and an awning of `n` wide
// stripes ending in scallops.
function stall(ctx, x, w, n) {
  const top = SHORE - 200;
  const stripe = [STALL.dark, STALL.light];
  flat(ctx, shape.rect(x, top + 26, w, 174), STALL.wall);
  flat(ctx, shape.round(x + 16, top + 62, w - 32, 70, 10), STALL.dark, 0);
  flat(ctx, shape.round(x - 6, SHORE - 74, w + 12, 12, 5), STALL.wall, 0);
  const x0 = x - 24;
  const sw = (w + 48) / n;
  ctx.save();
  ctx.clip(shape.poly([[x0, top + 48], [x0 + 20, top], [x0 + n * sw - 20, top], [x0 + n * sw, top + 48]]));
  for (let k = 0; k < n; k++) {
    ctx.fillStyle = stripe[k % 2];
    ctx.fillRect(x0 + k * sw - 0.5, top, sw + 1, 48);
  }
  ctx.restore();
  for (let k = 0; k < n; k++) {
    ctx.fillStyle = stripe[k % 2];
    ctx.beginPath();
    ctx.arc(x0 + (k + 0.5) * sw, top + 47.5, sw / 2, 0, Math.PI);
    ctx.fill();
  }
}

// A helter-skelter: a tapered tower with the slide winding round it.
function helter(ctx, x) {
  const top = SHORE - 222;
  const tower = shape.poly([[x - 58, SHORE], [x - 32, top], [x + 32, top], [x + 58, SHORE]]);
  flat(ctx, tower, STALL.wall);
  ctx.save();
  ctx.clip(tower);
  for (let y = top + 30; y < SHORE; y += 66) flat(ctx, shape.poly([[x - 70, y], [x + 70, y + 30], [x + 70, y + 50], [x - 70, y + 20]]), HELTER, 0);
  ctx.restore();
  flat(ctx, archway(x, SHORE, 15, 41), STALL.dark, 0);
  flat(ctx, shape.poly([[x - 42, top + 2], [x, top - 50], [x + 42, top + 2]]), STALL.dark, 3);
  dot(ctx, x, top - 54, 6, STALL.dark);
}

// ---------------------------------------------------------------- sea

function paintSea(res, { top, bottom, parallax, fill, swell, wave: [cell, len, lw], seed }) {
  // A band with a swell has a rolling top edge. It stays above `top`, over
  // the band behind, so no gap can open between the two.
  const lip = swell ? Math.ceil(swell * 2) + 4 : 0;
  const h = bottom - top + lip;
  const lay = makeLayer(SEA_W, h, res);
  const { ctx } = lay;
  const r = rng(seed * 31);
  const edge = [];
  for (let x = 0; x <= SEA_W; x += 8) edge.push([x, swell ? lip - 2 - swell * (1 + periodic(x, SEA_W, [[0.65, 5, seed], [0.35, 9, seed * 2.3]])) : 0]);
  flat(ctx, shape.poly([[0, h], ...edge, [SEA_W, h]]), fill, 0);
  if (!swell) {
    ctx.fillStyle = MIRROR;
    ctx.fillRect(0, 0, SEA_W, 3);
  }
  // Sparse paper wave dashes in two loose rows.
  const room = Math.min(bottom, WATER + 8) - top - 22;
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < Math.floor(SEA_W / cell); k++) {
      if (r() < 0.3) continue;
      const s = r.range(0.75, 1.25);
      const x = (k + 0.15 + row * 0.45 + r() * 0.3) * cell;
      const y = lip + 14 + (room * (row + 0.5)) / 2 + r.range(-3, 3);
      if (x + len * s < SEA_W - 8) dash(ctx, x, y, len * s, lw, C.paper);
    }
  }
  return { ...lay, top: top - lip, parallax };
}

// Trace a rolling water line across the screen onto the current path.
function seaLine(ctx, y0, wx, t, amp, k = 1) {
  for (let sx = -16; sx <= W + 16; sx += 16) {
    ctx.lineTo(sx, y0 + Math.sin((sx + wx) * 0.03 * k + t * 3 * k) * amp + Math.sin((sx + wx) * 0.011 * k - t * 1.7 * k) * amp * 0.6);
  }
}

// ---------------------------------------------------------------- foreground railing

// A railing along the very bottom of the frame, below everything that is
// played on: fat dark posts with ball tops, and one thick rope slung
// between them.
const RAIL_POST = 320;

function paintFront(res) {
  const lay = makeLayer(FRONT.w, H - FRONT.top, res);
  const { ctx } = lay;
  // The rope, one sagging swag from post to post (the strip is a whole
  // number of swags wide, so it tiles).
  for (let x = RAIL_POST / 2 - RAIL_POST; x < FRONT.w; x += RAIL_POST) {
    const pts = [];
    for (let i = 0; i <= 8; i++) pts.push([x + (RAIL_POST * i) / 8, 42 + 16 * Math.sin((Math.PI * i) / 8)]);
    rope(ctx, pts, 9, { core: C.charcoal, casing: C.ink });
  }
  // The posts: a little fatter in the middle, lit down their left side.
  for (let x = RAIL_POST / 2; x < FRONT.w; x += RAIL_POST) {
    const post = shape.smooth([[x - 13, 26], [x - 17, 58], [x - 15, lay.h + 6], [x + 15, lay.h + 6], [x + 17, 58], [x + 13, 26]]);
    ctx.fillStyle = C.ink;
    ctx.fill(post);
    ctx.save();
    ctx.clip(post);
    ctx.fillStyle = C.charcoal;
    ctx.fillRect(x - 20, 20, 12, lay.h);
    ctx.restore();
    cel(ctx, shape.oval(x, 17, 16), { fill: C.charcoal, shade: C.ink, depth: 9 });
  }
  return lay;
}

// ---------------------------------------------------------------- per-frame drawing

export function drawBackground(ctx, camX, g) {
  if (!L) paintAll();
  ctx.drawImage(L.sky.canvas, 0, 0, W, L.sky.h);
  drawClouds(ctx, camX, g);
  drawWheel(ctx, camX, g);
  tile(ctx, L.far, camX * FAR.parallax, FAR.top);
  tile(ctx, L.mid, camX * MID.parallax, MID.top);
  for (const band of L.sea) tile(ctx, band, camX * band.parallax, band.top);
  tile(ctx, L.bunting, camX * 0.5, 0);
}

export function drawForeground(ctx, camX, g) {
  if (!L) paintAll();
  const t = g.time;
  ctx.save();
  // Near water: a dark flat band in front of the pilings that stand in it,
  // and a deeper band along the bottom of the frame.
  for (const [i, y0, k, amp] of [[0, WATER + 8, 1, 2.5], [1, WATER + 62, 0.55, 4]]) {
    ctx.fillStyle = NEAR_WATER[i];
    ctx.beginPath();
    seaLine(ctx, y0, camX * (1 + i * 0.2), t, amp, k);
    ctx.lineTo(W + 16, H);
    ctx.lineTo(-16, H);
    ctx.fill();
  }
  // A few crisp wave lines, drifting past faster than the camera.
  for (let row = 0; row < 2; row++) {
    const sp = 240 + row * 60;
    const off = camX * (1 + row * 0.1) + t * 18 * (row + 1);
    const first = Math.floor(off / sp) - 1;
    for (let cell = first; cell < first + W / sp + 3; cell++) {
      const hsh = hash(cell, row);
      if (hsh < 0.25) continue;
      dash(ctx, cell * sp - off + hsh * sp * 0.6, WATER + 34 + row * 44 + (hsh - 0.5) * 10, (44 + row * 16) * (0.7 + hsh * 0.6), 3.6 + row * 0.6, NEAR_WAVES[row]);
    }
  }
  // The rim of the near water: one quiet line. Not paper: it runs under
  // every gap, and an unbroken paper line reads as a ledge to land on.
  ctx.strokeStyle = NEAR_RIM;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  seaLine(ctx, WATER + 8, camX, t, 2.5);
  ctx.stroke();
  ctx.restore();
  tile(ctx, L.front, camX * FRONT.parallax, FRONT.top);
}

// ---------------------------------------------------------------- platforms

const DECK = { slab: 34, tread: 12, shadow: 13, bulb: 7, pitch: 84 };
const FASCIA = { face: tone(3.3), shade: tone(2.8) }; // the painted strip the bulbs sit on

// A board you can stand on: a paper tread over a darker edge, inside one
// ink outline. Every platform of the pier is built on it.
function board(ctx, x, y, w, h, { tread = Math.round(h * 0.5), r = 6, face = C.silver, shade = C.ash } = {}) {
  const p = shape.round(x, y, w, h, r);
  cel(ctx, p, { fill: face, shade, depth: Math.min(5, (h - tread) * 0.4) });
  ctx.save();
  ctx.clip(p);
  ctx.fillStyle = C.paper;
  ctx.fillRect(x, y, w, tread);
  ctx.restore();
  stroke(ctx, [[x + 1, y + tread], [x + w - 1, y + tread]], LINE.detail);
  ink(ctx, p);
  return p;
}

// A row of big round bulbs, every other one lit; they swap on each beat and
// the lit ones swell with it.
function bulbs(ctx, pts, g, r = DECK.bulb) {
  const odd = Math.floor(g.beatCount ?? 0) & 1;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.small;
  pts.forEach(([x, y], k) => {
    const lit = (k & 1) === odd;
    ctx.fillStyle = lit ? C.paper : C.silver;
    ctx.beginPath();
    ctx.arc(x, y, r + (lit ? (g.beat ?? 0) : 0), 0, TAU);
    ctx.fill();
    ctx.stroke();
  });
}

// A stretch of boardwalk, `depth` px above the water, its top left corner
// at the origin.
function paintBoardwalk(ctx, w, depth) {
  // Fat pilings with one shadow band, and a paper foam ring where each
  // meets the water.
  const inset = Math.min(26, w * 0.25);
  const n = Math.max(2, Math.round(w / 200) + 1);
  for (let i = 0; i < n; i++) {
    const px = inset + ((w - inset * 2) * i) / (n - 1);
    piling(ctx, px, DECK.slab - 2, depth + 54, 28, null, { cap: false });
    ctx.strokeStyle = C.paper;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(px, depth + 1, 21, 5, 0, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }
  // The deck's shadow: one flat dark band across everything under the slab.
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(8, DECK.slab - 2, w - 16, DECK.shadow + 2);
  board(ctx, 0, 0, w, DECK.slab, { tread: DECK.tread, r: 7, ...FASCIA });
}

function ledge(ctx, d, g) {
  const depth = WATER - d.y;
  stamp(ctx, `pk:walk:${d.w}:${depth}`, d.w + 12, depth + 66, 6, 6, d.x, d.y, (c) => paintBoardwalk(c, d.w, depth));
  // The marquee bulbs along the fascia.
  const n = Math.max(2, Math.round((d.w - 48) / DECK.pitch) + 1);
  const pts = [];
  for (let k = 0; k < n; k++) pts.push([d.x + 24 + ((d.w - 48) * k) / (n - 1), d.y + (DECK.tread + DECK.slab) / 2]);
  bulbs(ctx, pts, g);
}

// A circus tub: a silver stand with a paper top over a flared lip, a waist
// pinched in a little and a flared foot, and one big star. A tub that can
// be smashed is split from top to bottom by a crack, with the dark inside
// showing.
const TUB = { tread: 11, lip: 5, pinch: 3.5, r: 8 };

function tubShape(w, h) {
  const { tread, lip, pinch, r } = TUB;
  const p = new Path2D();
  const side = (sx) => {
    // One side, from the lip down to the foot; sx = 0 left, 1 right.
    const x = (v) => (sx ? w - v : v);
    return [
      [x(0), tread + lip],
      [x(pinch + 1), tread + lip + 3],
      [x(pinch), h * 0.6],
      [x(0.5), h - 7],
      [x(-1), h],
    ];
  };
  const right = side(1);
  const left = side(0).reverse();
  p.moveTo(r, 0);
  p.lineTo(w - r, 0);
  p.quadraticCurveTo(w, 0, w, r);
  p.lineTo(...right[0]);
  p.lineTo(...right[1]);
  p.quadraticCurveTo(right[2][0] - 1, right[2][1], right[3][0], right[3][1]);
  p.quadraticCurveTo(w, h - 3, right[4][0], right[4][1]);
  p.lineTo(...left[0]);
  p.quadraticCurveTo(0, h - 3, left[1][0], left[1][1]);
  p.quadraticCurveTo(left[2][0] + 1, left[2][1], left[3][0], left[3][1]);
  p.lineTo(...left[4]);
  p.lineTo(0, r);
  p.quadraticCurveTo(0, 0, r, 0);
  p.closePath();
  p.bounds = [-1, 0, w + 2, h];
  p.size = Math.min(w, h);
  return p;
}

function paintTub(ctx, w, h, cracked) {
  const body = tubShape(w, h);
  cel(ctx, body, { fill: C.silver, shade: C.ash, depth: 5 });
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = C.paper;
  ctx.fillRect(-2, 0, w + 4, TUB.tread);
  ctx.restore();
  stroke(ctx, [[1, TUB.tread], [w - 1, TUB.tread]], LINE.detail);
  ink(ctx, body);
  const top = TUB.tread + TUB.lip;
  if (!cracked) return star(ctx, w / 2, (top + h) / 2 + 1, Math.min(w - 12, h - top) * 0.32, true, LINE.small);
  // The crack: an uneven zigzag, widest in the middle. [x, y, half width]
  const pts = [[0.5, 0, 2], [0.4, 0.2, 5], [0.57, 0.38, 8], [0.4, 0.58, 9], [0.56, 0.78, 6], [0.46, 1, 2]].map(([u, v, hw]) => [w * u, h * v, hw]);
  ctx.save();
  ctx.clip(body);
  flat(ctx, shape.poly([...pts.map(([x, y, hw]) => [x - hw, y]), ...pts.map(([x, y, hw]) => [x + hw, y]).reverse()]), C.ink, 0);
  stroke(ctx, [[w * 0.57, h * 0.38], [w * 0.76, h * 0.32], [w * 0.84, h * 0.4]], LINE.detail);
  stroke(ctx, [[w * 0.4, h * 0.58], [w * 0.22, h * 0.66]], LINE.detail);
  ctx.restore();
}

function block(ctx, b) {
  stamp(ctx, `pk:tub:${b.w}:${b.h}:${b.breakable}`, b.w + 10, b.h + 10, 5, 5, b.x, b.y, (c) => paintTub(c, b.w, b.h, b.breakable));
}

// A rickety plank on two thin piles that splay into the water, each with
// its paper foam ring: it has already snapped in the middle and sags there.
// Drawn centred on x = 0 with its top at y = 0; the whole thing (piles and
// all) tips over and drops when it goes.
const RICKETY = { pile: 16, splay: 0.075, into: 54 };

function crumble(ctx, c) {
  const w = c.w;
  const len = w / 2 - 2;
  const depth = WATER - (c.baseY ?? c.y); // from the plank's top to the water
  const legs = depth + RICKETY.into;
  const reach = w / 2 + 22;
  stamp(ctx, `pk:plank:${w}:${depth}`, reach * 2, legs + 16, reach, 8, 0, 0, (k) => {
    for (const sx of [-1, 1]) {
      const px = sx * w * 0.28;
      k.save();
      k.translate(px, 12);
      k.rotate(-sx * RICKETY.splay);
      piling(k, 0, 0, legs - 12, RICKETY.pile, null, { cap: false });
      k.restore();
      // The foam ring, where the pile meets the water.
      const fx = px + sx * Math.tan(RICKETY.splay) * (depth - 11);
      k.strokeStyle = C.paper;
      k.lineWidth = 3.2;
      k.lineCap = "round";
      k.beginPath();
      k.ellipse(fx, depth + 1, 14, 4.5, 0, 0.2, Math.PI - 0.2);
      k.stroke();
    }
    for (const d of [1, -1]) {
      // One half, from its outer end (the origin) to the splintered break.
      const half = shape.poly([[0, 0], [d * len, 0], [d * (len - 6), 6], [d * (len - 1), 11], [d * (len - 7), 17], [0, 17]]);
      k.save();
      k.translate((-d * w) / 2, 0);
      k.rotate(d * 0.05);
      cel(k, half, { fill: C.silver, shade: C.ash, depth: 4 });
      k.save();
      k.clip(half);
      k.fillStyle = C.paper;
      k.fillRect(-len, 0, len * 2, 9);
      k.restore();
      stroke(k, [[d, 9], [d * (len - 4), 9]], LINE.detail);
      ink(k, half);
      k.restore();
    }
  });
}

// Every rope that hangs from above the frame (trapeze, gondolas, shelves):
// a thin paper line in a slate casing. It only says why the thing stays
// up, so it is the quietest line on the playfield.
const HANG = [3.2, { core: C.paper, casing: C.slate }];

// A trapeze to grab: one rope down to a ring, two straight ink lines down
// to the bar, and the bar itself, fat and taped near its ends: the part you
// grab is the boldest part.
const TRAPEZE = { w: 96, h: 16, drop: 66, ring: 8 };

function hook(ctx, k, g) {
  const sw = g.hero?.swing?.hook === k ? 0 : Math.sin(g.time * 1.6 + k.x) * 5;
  const ax = k.x + sw * 0.3;
  const ay = k.y - TRAPEZE.drop;
  const bx = k.x + sw;
  rope(ctx, [[k.x, -20], [ax, ay]], ...HANG);
  stroke(ctx, [[bx - TRAPEZE.w / 2 + 9, k.y - 2], [ax, ay], [bx + TRAPEZE.w / 2 - 9, k.y - 2]], LINE.small);
  stamp(ctx, "pk:trapeze:2", TRAPEZE.w + 12, TRAPEZE.h + 12, TRAPEZE.w / 2 + 6, TRAPEZE.h / 2 + 6, bx, k.y, (c) => {
    const { w, h } = TRAPEZE;
    const grip = shape.round(-w / 2, -h / 2, w, h, h / 2);
    cel(c, grip, { fill: C.paper, shade: C.silver, depth: 4.5 });
    c.save();
    c.clip(grip);
    c.fillStyle = C.ink;
    for (const x of [-w / 2 + 12, w / 2 - 20]) c.fillRect(x, -h / 2, 8, h);
    c.restore();
    ink(c, grip);
  });
  shapeCel(ctx, shape.oval(ax, ay, TRAPEZE.ring), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  dot(ctx, ax, ay, 3);
}

// A gondola riding up and down: a silver tub under a paper rim, hung on two
// ropes that meet far above the frame.
function lift(ctx, l) {
  const { w } = l;
  const cx = l.x + w / 2;
  for (const s of [-1, 1]) rope(ctx, [[cx + s * 8, -20], [cx + s * (w / 2 - 15), l.y + 4]], ...HANG);
  stamp(ctx, `pk:gondola:${w}`, w + 12, 54, 6, 6, l.x, l.y, (c) => {
    const tub = new Path2D();
    tub.moveTo(9, 8);
    tub.lineTo(w - 9, 8);
    tub.quadraticCurveTo(w - 12, 40, w - 46, 40);
    tub.lineTo(46, 40);
    tub.quadraticCurveTo(12, 40, 9, 8);
    tub.closePath();
    shapeCel(c, tub, { fill: C.silver, shade: C.ash, depth: 7 });
    star(c, w / 2, 27, 9, true, LINE.detail);
    board(c, 0, 0, w, 14, { tread: 9 });
  });
}

// A marquee step that is only there on its beats. Three states that cannot
// be mistaken. Solid: a stretch of boardwalk (paper tread, fascia) with a
// close row of lit bulbs. About to go (the last half beat): the bulbs go
// out one by one from the right, and in the second half of the warning the
// whole step flashes white with black bulbs (the engine shakes it as well).
// Gone: only a dashed outline, to show where it will be. It snaps shut and
// open, squashed flat: it never fades.
const MARQUEE = { h: 24, tread: 12, bulb: 4.3, pitch: 28, out: C.slate };

function paintMarquee(ctx, w, flash) {
  const look = flash ? { face: C.paper, shade: C.paper } : FASCIA;
  board(ctx, 0, 0, w, MARQUEE.h, { tread: MARQUEE.tread, ...look });
}

function beat(ctx, b, g) {
  const { x, y, w } = b;
  ctx.save();
  ctx.strokeStyle = C.slate;
  ctx.lineWidth = LINE.detail;
  ctx.lineCap = "round";
  ctx.setLineDash([9, 9]);
  ctx.strokeRect(x + 3, y + 3, w - 6, 18);
  ctx.setLineDash([]);
  if (b.vis > 0.04) {
    const warn = b.warn ?? 0;
    const flash = warn > 0.5 && Math.floor(g.time * 14) % 2 === 0;
    ctx.translate(x + w / 2, y + 12);
    ctx.scale(0.9 + 0.1 * b.vis, b.vis);
    stamp(ctx, `pk:marquee:${w}:${flash}`, w + 12, MARQUEE.h + 12, 6, 6, -w / 2, -12, (c) => paintMarquee(c, w, flash));
    // The bulbs, drawn over the sprite: they count down from the right.
    const n = Math.max(1, Math.round((w - 30) / MARQUEE.pitch));
    const lit = warn ? Math.ceil((1 - warn) * (n + 1)) : n + 1;
    const by = -12 + (MARQUEE.tread + MARQUEE.h) / 2;
    for (let k = 0; k <= n; k++) {
      const on = k < lit;
      dot(ctx, -w / 2 + 15 + ((w - 30) * k) / n, by, MARQUEE.bulb * (on ? 1 : 0.85), flash ? C.ink : on ? C.paper : MARQUEE.out);
    }
  }
  ctx.restore();
}

// A coil spring: a striped pad on two fat turns of coil that run down into
// a socket set in the deck (a silver collar round a dark hole), so the coil
// has room to show its turns even at rest. The coil squeezes on the beat
// and stretches out as it throws the hero, with two rings of motion either
// side of the pad for a moment.
const SPRING = { pad: 10, over: 6, turns: 2, rx: 22, ry: 3.5, wire: 4.6, kick: 18, collar: [34, 6.2], hole: [26, 4], sink: 6 };

function spring(ctx, s, g) {
  const k = s.squish; // 1 as it fires, back to 0 a fifth of a second later
  const { x, w } = s;
  const cx = x + w / 2;
  const base = s.base ?? s.y + (s.h ?? 24);
  const top = s.y + (k > 0 ? -Math.sin((k * Math.PI) / 2) * SPRING.kick : (g.beat ?? 0) * 2.5);
  // The socket, lying on the deck's tread.
  const sy = base + SPRING.sink;
  const [cw, ch] = SPRING.collar;
  const [hw, hh] = SPRING.hole;
  stamp(ctx, "pk:socket", cw * 2 + 8, ch * 2 + 8, cw + 4, ch + 4, cx, sy, (c) => {
    shapeCel(c, shape.oval(0, 0, cw, ch), { fill: C.silver, shade: C.ash, depth: 2.5, line: LINE.small });
    c.fillStyle = C.ink;
    c.fill(shape.oval(0, -0.5, hw, hh));
  });
  coil(ctx, cx, top + SPRING.pad - 2, sy + 6);
  // The collar's near lip, in front of the coil where it goes down.
  stamp(ctx, "pk:socketlip", cw * 2 + 8, ch + 8, cw + 4, 4, cx, sy, (c) => {
    const lip = new Path2D();
    lip.ellipse(0, 0, cw, ch, 0, 0, Math.PI);
    lip.ellipse(0, -0.5, hw, hh, 0, Math.PI, 0, true);
    lip.closePath();
    c.fillStyle = C.silver;
    c.fill(lip);
    const rim = new Path2D();
    rim.ellipse(0, 0, cw, ch, 0, 0.05, Math.PI - 0.05);
    ink(c, rim, LINE.small);
    const edge = new Path2D();
    edge.ellipse(0, -0.5, hw, hh, 0, 0.12, Math.PI - 0.12);
    ink(c, edge, LINE.thin);
  });
  // The pad: paper with three bold upright stripes (slanting ink and paper
  // is the bar's warning hem, so these stand up straight).
  stamp(ctx, `pk:pad:${w}`, w + SPRING.over * 2 + 8, SPRING.pad + 8, SPRING.over + 4, 4, x, top, (c) => {
    const pw = w + SPRING.over * 2;
    const pad = shape.round(-SPRING.over, 0, pw, SPRING.pad, SPRING.pad / 2);
    cel(c, pad, { fill: C.paper, shade: C.silver, depth: 3 });
    c.save();
    c.clip(pad);
    c.fillStyle = C.ink;
    for (const i of [-1, 0, 1]) c.fillRect(w / 2 + i * 20 - 4.5, 0, 9, SPRING.pad);
    c.restore();
    ink(c, pad, LINE.small);
  });
  if (k > 0) {
    // Boing: two short arcs each side, flying out as the pad comes down.
    const out = (1 - k) * 8;
    ctx.save();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.small;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      const ex = side < 0 ? x - SPRING.over : x + w + SPRING.over;
      for (const r of [9, 17]) {
        const a = side < 0 ? Math.PI : 0;
        ctx.beginPath();
        ctx.arc(ex - side * 6, top + SPRING.pad / 2, r + out, a - 0.55, a + 0.55);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

// The coil between the pad (y0) and the socket (y1): a helix seen from a
// little above, its near half in bold ink and its far half in thin ash.
function coil(ctx, cx, y0, y1) {
  const { turns, rx, ry } = SPRING;
  // From the top of the first turn (behind, under the pad) to the bottom of
  // the last (in front, down in the socket).
  const n = turns + 0.5;
  const pitch = Math.max(0, y1 - y0 - ry * 2) / n;
  const steps = Math.round(n * 24);
  const at = (i) => {
    const a = (i / 24) * TAU - Math.PI / 2; // i / 24 turns from the top
    return [cx - Math.cos(a) * rx, y0 + ry + (i / 24) * pitch + Math.sin(a) * ry, Math.sin(a) > 0];
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const near of [false, true]) {
    ctx.strokeStyle = near ? C.ink : C.ash;
    ctx.lineWidth = near ? SPRING.wire : LINE.small;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= steps; i++) {
      const [px, py, front] = at(i);
      if (front === near) {
        if (!pen) ctx.moveTo(...at(Math.max(0, i - 1)));
        ctx.lineTo(px, py);
        pen = true;
      } else {
        if (pen) ctx.lineTo(px, py); // on to where the wire turns away
        pen = false;
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

// A balloon to bounce off: a paper body, one shine, a bold string. It
// leans from side to side and squashes on the beat. Painted with its knot
// 36 px below the origin.
function paintBalloon(ctx) {
  const body = new Path2D();
  body.moveTo(0, 33);
  body.bezierCurveTo(-13, 27, -28, 12, -28, -4);
  body.bezierCurveTo(-28, -21, -15, -31, 0, -31);
  body.bezierCurveTo(15, -31, 28, -21, 28, -4);
  body.bezierCurveTo(28, 12, 13, 27, 0, 33);
  body.closePath();
  shapeCel(ctx, shape.poly([[0, 31], [-6.5, 40], [6.5, 40]]), { fill: C.ink, line: LINE.small });
  shapeCel(ctx, body, { fill: C.paper, shade: C.silver, depth: 9 });
  // The shine: a short arc inside the lit edge.
  ctx.lineWidth = LINE.small;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, -2, 18.5, Math.PI * 1.08, Math.PI * 1.36);
  ctx.stroke();
}

function balloon(ctx, b, g) {
  const cx = b.x + b.w / 2;
  const cy = b.y + 30;
  const lean = Math.sin(g.time * 2.3 + b.seed) * 0.1;
  const k = 1 + (g.beat ?? 0) * 0.05;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.small;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy + 38);
  ctx.bezierCurveTo(cx - 9 - lean * 70, cy + 54, cx + 9 - lean * 40, cy + 70, cx - lean * 90, cy + 88);
  ctx.stroke();
  ctx.save();
  ctx.translate(cx, cy + 36);
  ctx.rotate(lean);
  ctx.scale(k, 1 / k);
  stamp(ctx, "pk:balloon", 76, 84, 38, 38, 0, -36, paintBalloon);
  ctx.restore();
}

// A shelf for an upper route: a length of boardwalk (paper tread, fascia,
// a flat dark band under it) hung on two ropes, each tied off in a ring on
// the plank.
function shelf(ctx, s) {
  const { w } = s;
  const h = s.h ?? 18;
  for (const x of [s.x + 17, s.x + w - 17]) rope(ctx, [[x, -20], [x, s.y - 6]], ...HANG);
  stamp(ctx, `pk:shelf:${w}:${h}`, w + 12, h + 32, 6, 16, s.x, s.y, (c) => {
    c.fillStyle = C.charcoal;
    c.fillRect(8, h - 2, w - 16, 11);
    for (const x of [17, w - 17]) shapeCel(c, shape.oval(x, -5, 6), { fill: C.paper, shade: C.silver, depth: 2.5, line: LINE.small });
    board(c, 0, 0, w, h, { tread: 8, ...FASCIA });
  });
}

// A bar to slide under: a strongman's iron weight on two rods, with a
// striped hem whose bottom edge is the bar's. Nothing about it is paper on
// top: you cannot stand on it.
const BAR = { h: 116, hem: 24 };

function bar(ctx, b) {
  const { w } = b;
  ctx.fillStyle = C.ink;
  for (const x of [b.x + 13, b.x + w - 13]) ctx.fillRect(x - 4, -20, 8, b.y - BAR.h + 30);
  stamp(ctx, `pk:bar:${w}`, w + 16, BAR.h + 8, 8, BAR.h + 6, b.x, b.y, (c) => {
    const mass = shape.poly([[7, -BAR.h], [w - 7, -BAR.h], [w, -12], [0, -12]]);
    cel(c, mass, { fill: C.charcoal, light: C.slate, depth: 10, gap: 5 });
    ink(c, mass, LINE.big);
    const hem = shape.round(-4, -BAR.hem - 2, w + 8, BAR.hem, 6);
    c.fillStyle = C.paper;
    c.fill(hem);
    c.save();
    c.clip(hem);
    for (let x = -30; x < w + 30; x += 26) flat(c, shape.poly([[x, 0], [x + 13, 0], [x + 13 + BAR.hem, -BAR.hem - 4], [x + BAR.hem, -BAR.hem - 4]]), C.ink, 0);
    c.restore();
    ink(c, hem);
  });
}

// ---------------------------------------------------------------- dressing

// The quiet finish for tall dressing (the same as the docks': see
// entities/deco.js). The hero's cap and body pass in front of these every
// few seconds, so they are never as strong as he is: a 3 px charcoal line,
// mid-grey wood, silver trim, slate for the darkest mass, and nothing dark
// at the height of his head.
const QUIET = { line: LINE.small, ink: C.charcoal, wood: tone(3.5), woodShade: tone(2.9), trim: C.silver, trimShade: tone(3.3), dark: C.slate };

function quiet(ctx, path, fill = QUIET.wood, depth = 5) {
  shapeCel(ctx, path, { fill, shade: fill === QUIET.wood ? QUIET.woodShade : QUIET.trimShade, depth, line: QUIET.line, outline: QUIET.ink });
}

// A popcorn cart: a box on two wheels under a glass dome heaped with corn.
function decoPopcorn(ctx, d) {
  stamp(ctx, "pk:popcorn", 150, 170, 75, 164, d.x, d.y, (c) => {
    stroke(c, [[-50, -62], [-72, -70]], 9, QUIET.ink);
    stroke(c, [[-50, -62], [-72, -70]], 3.5, QUIET.wood);
    const dome = archway(0, -72, 40, 68);
    cel(c, dome, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 8 });
    c.save();
    c.clip(dome);
    c.fillStyle = C.paper;
    c.fill(shape.lobes([[-22, -76, 17], [2, -86, 20], [24, -76, 16], [-8, -72, 18]]));
    c.restore();
    stroke(c, [[-28, -112], [-28, -96]], LINE.small, C.paper);
    ink(c, dome, QUIET.line, QUIET.ink);
    quiet(c, shape.round(-52, -72, 104, 44, 8));
    quiet(c, shape.round(-57, -78, 114, 11, 5), QUIET.trim, 3);
    quiet(c, shape.oval(0, -145, 6), QUIET.trim, 2.5);
    for (const x of [-32, 32]) {
      quiet(c, shape.oval(x, -18, 17.5), QUIET.trim, 6);
      dot(c, x, -18, 4.5, QUIET.dark);
    }
  });
}

// A pier lamp: a post with three round globes on a bracket.
function decoLamp(ctx, d) {
  stamp(ctx, "pk:lamp", 110, 206, 55, 200, d.x, d.y, (c) => {
    const arms = new Path2D();
    arms.moveTo(-31, -160);
    arms.quadraticCurveTo(-31, -142, 0, -142);
    arms.quadraticCurveTo(31, -142, 31, -160);
    c.lineCap = "round";
    ink(c, arms, 11, QUIET.ink);
    ink(c, arms, 5, QUIET.wood);
    quiet(c, shape.rect(-6.5, -176, 13, 176));
    quiet(c, shape.round(-14, -12, 28, 12, 3));
    for (const [x, y] of [[-31, -170], [31, -170], [0, -186]]) {
      quiet(c, shape.oval(x, y, 13), QUIET.trim, 5);
      stroke(c, [[x - 5.5, y - 5], [x - 3, y - 7.5]], LINE.small, C.paper);
    }
  });
}

// A ticket kiosk: a round-topped window, a sill and a domed roof.
function decoTicket(ctx, d) {
  stamp(ctx, "pk:ticket", 130, 190, 65, 184, d.x, d.y, (c) => {
    quiet(c, shape.round(-40, -122, 80, 122, 4));
    const win = archway(0, -58, 21, 41);
    c.fillStyle = QUIET.woodShade;
    c.fill(win);
    ink(c, win, QUIET.line, QUIET.ink);
    quiet(c, shape.round(-29, -60, 58, 9, 4), QUIET.trim, 3);
    quiet(c, shape.round(-45, -11, 90, 11, 4), QUIET.trim, 3);
    const dome = new Path2D();
    dome.ellipse(0, -122, 47, 40, 0, Math.PI, 0);
    dome.closePath();
    quiet(c, dome, QUIET.trim, 8);
    quiet(c, shape.round(-51, -127, 102, 10, 4.5), QUIET.trim, 3);
    quiet(c, shape.oval(0, -168, 6.5), QUIET.trim, 2.5);
  });
}

// A high striker: a pale scale tapering up from a round foot to a bell, no
// taller than the lamps, with a mallet leaning on it.
function decoStriker(ctx, d) {
  stamp(ctx, "pk:striker:2", 120, 214, 50, 208, d.x, d.y, (c) => {
    c.save();
    c.translate(30, 0);
    c.rotate(0.16);
    quiet(c, shape.round(-4, -80, 8, 80, 3));
    quiet(c, shape.round(-16, -98, 32, 21, 7), QUIET.trim, 5);
    c.restore();
    const pole = shape.poly([[-12, -10], [-8, -166], [8, -166], [12, -10]]);
    quiet(c, pole, QUIET.trim, 6);
    for (const y of [-136, -104, -72]) stroke(c, [[-12 + (-10 - y) * 0.0256, y], [-1.5, y]], LINE.detail, QUIET.ink);
    quiet(c, shape.round(-7, -48, 14, 10, 4), QUIET.dark, 2);
    const foot = new Path2D();
    foot.ellipse(0, 0, 30, 15, 0, Math.PI, 0);
    foot.closePath();
    quiet(c, foot, QUIET.wood, 5);
    quiet(c, shape.oval(0, -180, 15), QUIET.trim, 6);
    stroke(c, [[-7, -185], [-4.5, -188.5]], LINE.small, C.paper);
  });
}

// The bottle toss: a pyramid of milk bottles on a round table with a cloth,
// and two balls on the deck beside it. The hero runs past it, so it is in
// the quiet finish, with paper only for a glint on each bottle.
function decoBottles(ctx, d) {
  stamp(ctx, `pk:bottles:2:${d.flip}`, 160, 162, d.flip ? 90 : 70, 156, d.x, d.y, (c) => {
    if (d.flip) c.scale(-1, 1);
    for (const [x, r] of [[72, 8.5], [56, 7]]) quiet(c, shape.oval(x, -r - 1, r), QUIET.trim, 3);
    const cloth = new Path2D();
    cloth.moveTo(-52, -46);
    cloth.lineTo(-56, -14);
    for (let k = 0; k < 4; k++) cloth.quadraticCurveTo(-42 + k * 28, 0, -28 + k * 28, -14);
    cloth.lineTo(52, -46);
    cloth.closePath();
    quiet(c, cloth, QUIET.wood, 8);
    quiet(c, shape.round(-58, -52, 116, 11, 5.5), QUIET.wood, 3);
    const bottle = (x, y) => {
      const p = new Path2D();
      p.moveTo(x - 9, y);
      p.lineTo(x - 9, y - 16);
      p.quadraticCurveTo(x - 9, y - 23, x - 4, y - 26);
      p.lineTo(x - 4, y - 32);
      p.lineTo(x + 4, y - 32);
      p.lineTo(x + 4, y - 26);
      p.quadraticCurveTo(x + 9, y - 23, x + 9, y - 16);
      p.lineTo(x + 9, y);
      p.closePath();
      quiet(c, p, QUIET.trim, 4.5);
      stroke(c, [[x - 5, y - 19], [x - 3, y - 22]], LINE.thin, C.paper);
    };
    for (const [x, y] of [[-22, -53], [0, -53], [22, -53], [-11, -86], [11, -86], [0, -119]]) bottle(x, y);
  });
}

// The way out: the pier's gate, two posts and an arch with bulbs and a star.
// It stands 28 px into its 300 px slot, clear of the finish pennant and of
// the hero where he stops. The arch is a band 42 px deep between two curves;
// arch(u) is a point on its middle line.
const GATE = { x: 28, w: 272, rise: 70, top: -250 };
const arch = (u, dy = 0) => [GATE.x + u * GATE.w, GATE.top + 34 + dy - 4 * u * (1 - u) * GATE.rise];

function decoGate(ctx, d, g) {
  stamp(ctx, "pk:gate", 332, 352, 16, 346, d.x, d.y, (c) => {
    for (const x of [GATE.x + 8, GATE.x + GATE.w - 36]) {
      shapeCel(c, shape.round(x, -220, 28, 220, 5), { fill: C.silver, shade: C.ash, depth: 8 });
      shapeCel(c, shape.round(x - 5, -12, 38, 12, 4), { fill: C.silver, shade: C.ash, depth: 3 });
    }
    const band = [];
    for (let i = 0; i <= 24; i++) band.push(arch(i / 24, 21));
    for (let i = 24; i >= 0; i--) band.push(arch(i / 24, -21));
    shapeCel(c, shape.poly(band), { fill: C.paper, shade: C.silver, depth: 8, line: LINE.big });
    star(c, GATE.x + GATE.w / 2, GATE.top - GATE.rise + 4, 25, true, LINE.prop);
  });
  bulbs(ctx, [0.1, 0.26, 0.42, 0.58, 0.74, 0.9].map((u) => [d.x + arch(u)[0], d.y + arch(u)[1]]), g, 8);
}

// ---------------------------------------------------------------- the Captain's coaster train

// Train coordinates, like every chaser's: x = 0 at the front, y = 0 at the
// waterline, so the ledges the hero runs on are at y = -80. The side wall of
// a car stays well below that line (so the boardwalk's paper tread shows
// over it) all the way to the nose: the train never hides the hero's
// footing when the Captain is close. What gives it its height is at the
// back of the Captain's car, well behind the nose: a raised box seat, where
// he rides high as the brakeman, and a tall seat back behind him.
const CAR = { len: 172, pitch: 184, wall: -64, floor: -24, wheel: 14 };
const RAIL = -12; // top of the rail
// The box seat and seat back of the lead car (car coordinates), and where
// the Captain sits on it: his shoulders above the band the sliding hero
// passes through, his front a good 120 px behind the nose.
const SEAT = { x0: -96, x1: 16, top: -142, back: -238, capX: -40, capY: -150, capS: 1.15 };

// The low tub every car is built on, nose to the right, with its seat back
// at the rear rising to `back` (or a plain rear, with no `back`). The
// middle of the car is at x = 0.
function tubPath(back) {
  const body = new Path2D();
  body.moveTo(-84, CAR.floor);
  if (back) {
    body.lineTo(-86, back + 22);
    body.quadraticCurveTo(-87, back, -66, back);
    body.quadraticCurveTo(-46, back, -44, back + 24);
  } else {
    body.lineTo(-86, CAR.wall + 10);
    body.quadraticCurveTo(-86, CAR.wall, -74, CAR.wall);
  }
  body.lineTo(-42, CAR.wall);
  body.lineTo(36, CAR.wall);
  body.quadraticCurveTo(74, CAR.wall, 82, -46);
  body.quadraticCurveTo(88, CAR.floor, 66, CAR.floor);
  body.closePath();
  return body;
}

// The tub's bold stripes, below its wall.
function carStripes(ctx, body) {
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = C.ink;
  for (let x = -78; x < 50; x += 36) ctx.fillRect(x, CAR.wall + 8, 18, 60);
  ctx.restore();
}

// A trailing car: the tub with a starred seat back.
function paintCar(ctx) {
  const body = tubPath(-136);
  cel(ctx, body, { fill: C.paper, shade: C.silver, depth: 9 });
  carStripes(ctx, body);
  star(ctx, -65, -104, 12, true, LINE.small);
  ink(ctx, body, LINE.big);
}

// The Captain's car: the tub, a plain paper box seat on it with a rounded
// front, and a tall seat back, all inside one outline; one line marks where
// the box sits on the tub. The box is left plain: the sliding hero's head
// passes in front of it.
function paintLeadCar(ctx) {
  const tub = tubPath(null);
  const r = 30; // the box's rounded front
  const front = [];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    front.push([SEAT.x1 - r + Math.sin(a) * r, SEAT.top + r - Math.cos(a) * r]);
  }
  const box = shape.poly([[SEAT.x0, CAR.wall + 6], [SEAT.x0, SEAT.top], ...front, [SEAT.x1 + 3, CAR.wall + 6]]);
  const back = shape.round(SEAT.x0, SEAT.back, 62, CAR.wall - SEAT.back, 26);
  for (const p of [back, box, tub]) inkBehind(ctx, p, LINE.big);
  cel(ctx, back, { fill: C.paper, shade: C.silver, depth: 8 });
  cel(ctx, tub, { fill: C.paper, shade: C.silver, depth: 9 });
  cel(ctx, box, { fill: C.paper, shade: C.silver, depth: 9 });
  carStripes(ctx, tub);
  stroke(ctx, [[SEAT.x0 + 3, CAR.wall], [SEAT.x1, CAR.wall]], LINE.detail);
  // The star of the show, on the crest of the seat back over his cap.
  star(ctx, SEAT.x0 + 31, SEAT.back + 19, 12.5, true, LINE.small);
}

function wheel(ctx, x, y, r, spin) {
  dot(ctx, x, y, r);
  for (const a of [spin, spin + Math.PI / 2]) {
    const [dx, dy] = [Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58];
    stroke(ctx, [[x - dx, y - dy], [x + dx, y + dy]], 3.4, C.paper);
  }
  dot(ctx, x, y, 3.6);
}

class Coaster extends Chaser {
  smokeOrigins() {
    return [];
  }

  paint(ctx, g) {
    const t = g.time;
    const front = -2 - CAR.len / 2; // the middle of the Captain's car
    // The track: one rail, on short posts that wade past in the water. It
    // ends under the nose of the train.
    const off = ((((g.camX ?? 0) + this.bow) % 130) + 130) % 130;
    for (let x = -30 - off; x > -this.bow - 40; x -= 130) {
      shapeCel(ctx, shape.rect(x - 7, RAIL + 6, 14, 30), { fill: C.silver, shade: C.ash, depth: 5 });
    }
    shapeCel(ctx, shape.round(-this.bow - 40, RAIL, this.bow + 32, 8, 4), { fill: C.silver, shade: C.ash, depth: 3 });

    // Three cars, the Captain riding high on the front one.
    for (let i = 2; i >= 0; i--) {
      ctx.save();
      ctx.translate(front - i * CAR.pitch, Math.sin(t * 10 + i * 2) * 1.5);
      if (i) stroke(ctx, [[80, -36], [CAR.pitch - 80, -36]], 8);
      if (i) stamp(ctx, "pk:car:2", 196, 150, 98, 144, 0, 0, paintCar);
      else {
        stamp(ctx, "pk:car:lead", 206, 252, 108, 246, 0, 0, paintLeadCar);
        // His base is cut flat inside the box seat's top line.
        ctx.save();
        ctx.beginPath();
        ctx.rect(-130, -300, 260, 300 + SEAT.top + 1);
        ctx.clip();
        captain(ctx, SEAT.capX, SEAT.capY, t * ((g.bpm ?? 120) / 120), SEAT.capS, { rim: C.paper });
        ctx.restore();
      }
      for (const wx of [-50, 50]) wheel(ctx, wx, RAIL - CAR.wheel, CAR.wheel, this.wheel);
      ctx.restore();
    }

    // A few sparks fly back from the wheels of the Captain's car.
    for (let i = 0; i < 3; i++) {
      const k = (t * 2.4 + i / 3) % 1;
      const x = front + (i === 1 ? 50 : -50) - 14 - k * 40;
      const y = RAIL - 3 - Math.sin(k * Math.PI) * (14 + i * 6);
      const pts = [];
      for (let j = 0; j < 8; j++) {
        const r = (3.5 + 7 * (1 - k)) * (j % 2 ? 0.4 : 1);
        pts.push([x + Math.cos((j * TAU) / 8) * r, y + Math.sin((j * TAU) / 8) * r]);
      }
      shapeCel(ctx, shape.poly(pts), { fill: C.paper, line: LINE.thin });
    }

    if (this.tootT > 0) {
      // The whistle: three rings of noise going up and back from the
      // Captain's head, out past the crest of his seat.
      const k = 1 - this.tootT / 0.7;
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = LINE.small;
      ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(front + SEAT.capX, SEAT.capY - 35, 80 + i * 12 + k * 20, -2.45, -1.75);
        ctx.stroke();
      }
    }
  }
}

registerChaser("coaster", Coaster);

export default {
  id: "park",
  name: "Jubilee Pier",
  decoKinds: ["popcorn", "balloons", "ticket", "striker"],
  perch: "gull",
  landingSign: "THE GRAND FINALE",
  fall: { fx: "splash", text: "SPLASH!" },
  chaser: "coaster",
  drawBackground,
  drawForeground,
  skins: { ledge, block, crumble, hook, lift, beat, spring, balloon, shelf, bar },
  decos: {
    popcorn: decoPopcorn,
    balloons: decoLamp,
    ticket: decoTicket,
    striker: decoStriker,
    stack: decoBottles,
    shed: decoGate,
  },
};
