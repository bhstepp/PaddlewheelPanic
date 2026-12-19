// Shared painting helpers for zone themes: tiled parallax layers, skies,
// suns, clouds, birds, rock and tree shapes, drifting mist, and the two
// gameplay cues every zone must draw the same way: the boss lever's light
// and the ghost's floor shadow. All in the kit's finish (see ../ink.js):
// flat tones, one crisp shadow shape, clean uniform lines, no texture.
import { PALETTE as C } from "../palette.js";
import { CONFIG } from "../../config.js";
import { TAU, LINE, rng, makeLayer, wash, paperTexture, roughStroke, shape, cel, shapeCel, inkBehind, mix, alpha, darker, tone } from "../ink.js";

export const W = CONFIG.width;
export const H = CONFIG.height;

export function line(ctx, color, w) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

export function periodic(x, period, terms) {
  let y = 0;
  for (const [amp, k, ph] of terms) y += amp * Math.sin((x / period) * TAU * k + ph);
  return y;
}

// Draw a horizontally repeating layer at a parallax offset.
export function tile(ctx, lay, offset, y) {
  const w = lay.w;
  let x = -(((offset % w) + w) % w);
  for (; x < W; x += w) ctx.drawImage(lay.canvas, x, y, w, lay.h);
}

// A clean vertical-gradient sky, W wide and h tall. stops: [[0, color], ...]
// from the top down; keep them light (silver at the top to paper at the
// horizon is the house sky). `extra(ctx)` paints a sun or moon on it: see
// sunDisc(). No texture; `seed` is unused and kept for old calls.
export function paintSky(res, h, stops, seed = 7, extra = null) {
  const lay = makeLayer(W, h, res);
  const { ctx } = lay;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [k, c] of stops) g.addColorStop(k, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, h);
  extra?.(ctx);
  return lay;
}

// A big clean sun or moon: a flat disc with one faint ring around it.
//   fill   disc colour (default paper)
//   ring   false for no ring
export function sunDisc(ctx, x, y, r, { fill = C.paper, ring = true } = {}) {
  if (ring) {
    ctx.save();
    ctx.strokeStyle = alpha(fill, 0.35);
    ctx.lineWidth = Math.max(3, r * 0.16);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.38, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// The kit's clouds, in the 440 x 200 layer paintCloud() returns.
const CLOUD = {
  base: 158, // the flat bottom
  belly: 11, // height of the belly under each lobe
  slab: 26, // height of the slab that joins the lobes along the bottom
  width: 336, // the widest a cloud gets
  peak: { 4: [54, 62], 5: [58, 66] }, // radius of the biggest lobe of a four- and of a five-lobe cloud
  // How many times smaller than the biggest lobe the end lobe is, when 1, 2
  // or 3 lobes step down to it, and how those steps share the fall: they
  // grow outward, and no lobe is more than 1.5 times its neighbour (past
  // that, a small lobe meets the big one's side where it is near vertical).
  fall: [null, [1.3, 1.5], [1.7, 2.0], [2.0, 2.25]],
  share: [null, [1], [0.45, 0.55], [1 / 6, 2 / 6, 3 / 6]],
  gap: [0.62, 0.72], // distance between two lobes' centres, as a part of the sum of their radii
};

// The lobes of cloud number `seed`, left to right, as [centre x, radius,
// sink]. A lobe's circle rests on the flat bottom and then sinks that far
// below it, the big ones deepest, so the cloud grows wider faster than it
// grows tall.
function cloudLobes(seed) {
  const r = rng(seed);
  const n = r() < 0.5 ? 4 : 5;
  // Where the biggest lobe is: a five-lobe cloud mostly has it in the middle.
  const peak = n === 4 ? (r() < 0.5 ? 1 : 2) : r.pick([2, 2, 1, 3]);
  const rad = new Array(n);
  rad[peak] = r.range(...CLOUD.peak[n]);
  const stepDown = (steps, dir) => {
    const fall = r.range(...CLOUD.fall[steps]);
    for (let j = 0; j < steps; j++) {
      const i = peak + dir * (j + 1);
      rad[i] = rad[i - dir] / fall ** CLOUD.share[steps][j];
    }
  };
  stepDown(peak, -1);
  stepDown(n - 1 - peak, 1);
  const xs = [0];
  for (let i = 1; i < n; i++) xs.push(xs[i - 1] + r.range(...CLOUD.gap) * (rad[i - 1] + rad[i]));
  // Keep it inside the layer, and centre it.
  const width = rad[0] + xs[n - 1] + rad[n - 1];
  const s = Math.min(1, CLOUD.width / width);
  const left = 220 - (width * s) / 2 + rad[0] * s;
  return rad.map((ra, i) => {
    const end = i === 0 || i === n - 1;
    return [left + xs[i] * s, ra * s, end ? 0 : Math.min(10, Math.max(0, (ra * s - 30) * 0.3))];
  });
}

// A chunky cartoon cloud on a 440 x 200 layer (drawClouds places it): a
// few big round lobes on a flat bottom, a paper body and a flat belly with
// a crisp scalloped edge. Every seed gives another cloud of the same
// family: four or five lobes, one of them the biggest and the rest stepping
// down from it to both ends. It is centred on x = 220 and its flat bottom
// is at y = 158; it is 230 to 336 px wide and 100 to 122 px tall.
//   fill    body colour (default paper)
//   belly   flat underside colour (default silver)
//   ink     outline colour, or null for none (default: a thin pale line
//           that just lifts the cloud off a light sky)
//   lw      outline width (default LINE.back)
export function paintCloud(res, seed, { fill = C.paper, belly = C.silver, ink = mix(C.silver, C.ash, 0.55), lw = LINE.back } = {}) {
  const lay = makeLayer(440, 200, res);
  const { ctx } = lay;
  const { base } = CLOUD;
  const lobes = cloudLobes(seed);
  const body = new Path2D();
  const lit = new Path2D();
  for (const [x, rad, sink] of lobes) {
    const y = base - rad + sink;
    if (sink > 0) {
      // The part of the lobe above the flat bottom.
      const a = Math.asin((rad - sink) / rad);
      body.moveTo(x - Math.cos(a) * rad, base);
      body.arc(x, y, rad, Math.PI - a, a);
      body.closePath();
    } else {
      body.moveTo(x + rad, y);
      body.arc(x, y, rad, 0, TAU);
    }
    // The lit part of every lobe is the lobe moved straight up, to stop the
    // same distance short of the bottom; what is left below it is the belly.
    const ly = base - CLOUD.belly - rad;
    lit.moveTo(x + rad, ly);
    lit.arc(x, ly, rad, 0, TAU);
  }
  const x0 = lobes[0][0];
  const x1 = lobes[lobes.length - 1][0];
  body.rect(x0, base - CLOUD.slab, x1 - x0, CLOUD.slab);
  if (ink && lw > 0) inkBehind(ctx, body, lw, ink);
  ctx.fillStyle = belly;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  ctx.fillStyle = fill;
  ctx.fill(lit);
  ctx.restore();
  return lay;
}

// Drifting clouds that squash on the beat. `clouds` are paintCloud() layers.
export function drawClouds(ctx, clouds, camX, g, { y0 = 10, spread = 120, speed = 7 } = {}) {
  const span = 1300;
  const off = camX * 0.05 + g.time * speed;
  for (let i = -1; i < 3; i++) {
    const cell = Math.floor(off / span) + i;
    const hsh = Math.abs(Math.sin(cell * 91.7)) % 1;
    const cx = cell * span - off + hsh * 600;
    const cy = y0 + ((hsh * 7.3) % 1) * spread;
    const sc = 0.7 + ((hsh * 3.1) % 1) * 0.45;
    const k = 1 + g.beat * 0.05;
    const cl = clouds[((cell % clouds.length) + clouds.length) % clouds.length];
    ctx.save();
    ctx.translate(cx + 220 * sc, cy + 160 * sc);
    ctx.scale(sc * k, sc / k);
    ctx.drawImage(cl.canvas, -220, -160, cl.w, cl.h);
    ctx.restore();
  }
}

// A rounded union of lobes (rocks, stones, bushes, piles) drawn as one
// object: one outline around the whole silhouette, a flat fill and one
// crisp shadow shape on the lower right.
//   lobes   [[x, y, rx, ry], ...]
//   fill    flat colour (default silver)
//   ink, lw outline colour and width. The default is a background line
//           (slate, 1.6 px); lw 0 = no outline. On the playfield pass
//           ink: C.ink, lw: LINE.prop.
//   shade   the shadow: a colour, `true` (next darker tone), a number
//           0..1 (how far the fill leans toward ink; default 0.38), or
//           0 / null for none
// Returns the Path2D of the silhouette.
export function blob(ctx, lobes, { fill = C.silver, ink = C.slate, lw = 1.6, shade = 0.38 } = {}) {
  const p = shape.lobes(lobes);
  if (lw > 0) inkBehind(ctx, p, lw, ink);
  const tone = typeof shade === "number" ? (shade > 0 ? mix(fill, C.ink, shade * 0.6) : null) : shade;
  cel(ctx, p, { fill, shade: tone, amount: 0.2 });
  return p;
}

// A cartoon pine: one silhouette of three rounded tiers on a short trunk,
// flat fill, the right half one tone darker.
//   x, base, h   centre x, ground y and height
//   fill         flat colour (default slate). Far trees: use a pale tone.
//   ink, lw      outline colour and width. Default lw 0 (no outline), which
//                is right for backgrounds and silhouettes.
//   shade        colour of the darker half, `true` (default: a little
//                darker than `fill`), or null for a flat tree
export function pine(ctx, x, base, h, r, { fill = C.slate, ink = C.ink, lw = 0, shade = true } = {}) {
  const trunk = shape.rect(x - h * 0.035, base - h * 0.17, h * 0.07, h * 0.17);
  const tree = new Path2D();
  for (let i = 0; i < 3; i++) {
    const tb = base - h * 0.14 - i * h * 0.25;
    const tw = h * (0.3 - i * 0.075);
    const th = h * 0.36;
    tree.moveTo(x - tw, tb);
    tree.quadraticCurveTo(x - tw * 0.3, tb - th * 0.42, x, tb - th);
    tree.quadraticCurveTo(x + tw * 0.3, tb - th * 0.42, x + tw, tb);
    tree.quadraticCurveTo(x, tb + th * 0.14, x - tw, tb);
    tree.closePath();
  }
  if (lw > 0) {
    inkBehind(ctx, trunk, lw, ink);
    inkBehind(ctx, tree, lw, ink);
  }
  ctx.fillStyle = darker(fill, 1);
  ctx.fill(trunk);
  ctx.fillStyle = fill;
  ctx.fill(tree);
  const dark = shade === true ? darker(fill, 0.55) : shade;
  if (dark) {
    ctx.save();
    ctx.clip(tree);
    ctx.fillStyle = dark;
    ctx.fillRect(x + h * 0.03, base - h - 2, h * 0.4, h + 4);
    ctx.restore();
  }
}

// The crow's two finishes. Perched, it is dressing in the playfield finish,
// like the River's gull and the Studio's pigeon: a two-tone bird under one
// 3 px ink outline (a slate body, its folded wing and its beak charcoal,
// and a paper eye in a charcoal ring). It is the darkest perched bird, but
// never one solid black mass, which would be as heavy as the hero. In the
// air it belongs to the backdrop (see drawAirborne in entities/deco.js,
// which shrinks and fades every bird that has taken off): one flat
// silhouette in the backdrop's darkest tone, its far wing a step paler, and
// no line anywhere.
const CROW = {
  perched: { body: C.slate, wing: C.charcoal, beak: C.charcoal, eye: C.paper, ring: C.charcoal, line: C.ink },
  air: { body: C.ash, far: tone(3.5) },
};

let crowParts = null;
function crowPaths() {
  if (crowParts) return crowParts;
  // Perched, feet at (0, 0): a fat body running back to a tail, and a round head.
  const body = new Path2D();
  body.moveTo(-28, -8);
  body.quadraticCurveTo(-20, -18, -14, -22);
  body.bezierCurveTo(-6, -33, 12, -32, 14, -19);
  body.bezierCurveTo(15, -10, 4, -6, -8, -7);
  body.closePath();
  body.moveTo(19.5, -29);
  body.arc(11, -29, 8.5, 0, TAU);
  const beak = shape.poly([[17, -33], [30, -27], [17, -24]]);
  const fold = new Path2D(); // the folded wing: the back above this edge, clipped to the body
  fold.moveTo(3, -22.5);
  fold.bezierCurveTo(3.5, -15, -7, -11.5, -18, -12.5);
  fold.lineTo(-31, -8.5);
  fold.lineTo(-31, -40);
  fold.lineTo(-1, -40);
  fold.closePath();
  const legs = new Path2D();
  legs.moveTo(-3, -9);
  legs.lineTo(-4, 0);
  legs.moveTo(4, -9);
  legs.lineTo(5, 0);
  // Flying right, centred on (0, 0): a plump teardrop running back into a
  // short fan of tail, a ball on its front and a stout bill. All three are
  // wound the same way, so one fill covers the parts where they overlap.
  const flier = new Path2D();
  flier.moveTo(-27, -6);
  flier.quadraticCurveTo(-20, -4, -13, -4.5);
  flier.bezierCurveTo(-7, -8, 0, -8.5, 5, -8);
  flier.bezierCurveTo(10.5, -7.5, 13.5, -3.5, 13.5, 0.5);
  flier.bezierCurveTo(13.5, 6, 7, 9.5, 0, 9.5);
  flier.bezierCurveTo(-6, 9.5, -10, 4.5, -13, 1.5);
  flier.quadraticCurveTo(-20, 2.5, -26, 6);
  flier.quadraticCurveTo(-29.5, 0, -27, -6);
  flier.closePath();
  flier.moveTo(19.3, -5);
  flier.arc(12.5, -5, 6.8, 0, TAU);
  flier.moveTo(16, -9.6);
  flier.quadraticCurveTo(23.5, -8.6, 27.5, -3.6);
  flier.lineTo(16, 0.4);
  flier.closePath();
  crowParts = { body, beak, fold, legs, flier };
  return crowParts;
}

// One wing of the flying crow, filled flat. The shoulder is at (x, y); flap
// runs -1..1 (down..up). A wing swings between up and down through
// "straight back", where it is shortest: seen from the side, a wing in
// mid-stroke points at the viewer.
function crowWing(ctx, x, y, len, flap, fill) {
  const up = Math.min(1, Math.abs(flap));
  const l = len * (0.6 + 0.4 * up);
  const k = (0.8 + 0.2 * up) * (len / 30); // slimmer in mid-stroke
  const back = (25 + 65 * (1 - up)) * (Math.PI / 180); // raised, it leans 25 degrees back from upright
  ctx.save();
  ctx.translate(x, y + 1.5 * (1 - up));
  if (flap < 0) ctx.scale(1, -1); // the down stroke is the up stroke mirrored
  ctx.rotate(-Math.PI / 2 - back);
  // In the wing's own frame (+x along the wing, +y its leading edge): a
  // broad leaf with a round root on the shoulder, a full trailing edge and
  // a blunt tip swept back.
  ctx.beginPath();
  ctx.moveTo(0, 5.5 * k);
  ctx.bezierCurveTo(l * 0.35, 8.5 * k, l * 0.75, 7 * k, l * 0.96, 1.5 * k);
  ctx.quadraticCurveTo(l * 1.05, -3.5 * k, l * 0.9, -7 * k);
  ctx.bezierCurveTo(l * 0.7, -12.5 * k, l * 0.28, -13 * k, 0, -5.5 * k);
  ctx.arc(0, 0, 5.5 * k, -Math.PI / 2, Math.PI / 2, true);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

// A crow. Perched (fly = 0), it stands with its feet on (x, y) and bobs a
// little: the playfield finish. Once it has taken off (fly = seconds in
// the air), it is painted flying right, centred on (x + gx, y - 24 + gy)
// and within 32 px of that point, in the backdrop finish. The game makes
// it recede and fade (drawAirborne in entities/deco.js): there is no fade
// or scale in here.
export function crow(ctx, x, y, t, fly, gx = 0, gy = 0) {
  const P = crowPaths();
  ctx.save();
  if (fly) {
    const look = CROW.air;
    const flap = Math.cos(fly * 16); // it leaves the perch with its wings up
    ctx.translate(x + gx, y - 24 + gy);
    crowWing(ctx, 6.5, -4.5, 26, flap, look.far);
    ctx.fillStyle = look.body;
    ctx.fill(P.flier);
    crowWing(ctx, 2, -3, 30, flap, look.body);
    ctx.restore();
    return;
  }
  const look = CROW.perched;
  ctx.translate(x, y + Math.sin(t * 2 + x) * 1.2);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = look.wing;
  ctx.lineWidth = LINE.detail;
  ctx.stroke(P.legs);
  // One silhouette: body, head and beak outlined from behind, then filled,
  // so no line shows where they join.
  inkBehind(ctx, P.body, LINE.small, look.line);
  inkBehind(ctx, P.beak, LINE.small, look.line);
  ctx.fillStyle = look.beak;
  ctx.fill(P.beak);
  ctx.fillStyle = look.body;
  ctx.fill(P.body);
  ctx.save();
  ctx.clip(P.body);
  ctx.fillStyle = look.wing;
  ctx.fill(P.fold);
  ctx.restore();
  ctx.fillStyle = look.ring;
  ctx.beginPath();
  ctx.arc(13, -31, 3.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = look.eye;
  ctx.beginPath();
  ctx.arc(13, -31, 2.1, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// A colour made translucent. Accepts a palette colour or the old
// "rgba(r,g,b," prefix form.
const tint = (c, a) => (c.endsWith(",") ? `${c}${a})` : alpha(c, a));

let mistGrad = null;
let mistKey = "";
let mistCtx = null;
const mistHash = (n, b) => Math.abs(Math.sin(n * 12.9898 + b * 78.233) * 43758.5453) % 1;

// Drifting mist over a chasm or a cellar floor, drawn per frame in front of
// the playfield. Two parts, both clean:
//   - the frame darkens toward the bottom (a gradient: allowed for mist), so
//     a pit reads as deep and the bottom edge stays a dark foreground tone;
//   - three flat fog banks with low, lobed, crisp tops drift past at
//     different speeds, each a little denser than the one behind it.
// It starts at `top`, below where anything is played.
//   top     y where the fog banks begin (default 610)
//   color   fog colour (default silver). A palette colour or a mix();
//           the old "rgba(r,g,b," prefix form is still accepted
//   dark    colour the depth fades to (default ink)
//   depth   how dark the very bottom gets, 0..1 (default 0.85; 0 = none)
//   amount  fog strength multiplier (default 1; 0 = no fog banks)
export function drawMist(ctx, camX, g, { top = 610, color = C.silver, dark = C.ink, depth = 0.85, amount = 1 } = {}) {
  if (depth > 0) {
    const key = `${top}|${dark}|${depth}`;
    if (mistCtx !== ctx || mistKey !== key) {
      mistGrad = ctx.createLinearGradient(0, top - 30, 0, H);
      mistGrad.addColorStop(0, tint(dark, 0));
      mistGrad.addColorStop(1, tint(dark, depth));
      mistCtx = ctx;
      mistKey = key;
    }
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, top - 30, W, H - top + 30);
  }
  if (amount <= 0) return;
  for (let b = 0; b < 3; b++) {
    const sp = 150 + b * 50; // lobe spacing
    const base = top + 34 + b * 24; // the line the lobes sit on
    const tall = 18 + b * 7; // lobe height
    const off = camX * (0.75 + b * 0.2) + g.time * (9 + b * 7) + b * 137;
    const first = Math.floor(off / sp) - 1;
    ctx.fillStyle = tint(color, Math.min(1, (0.1 + b * 0.05) * amount));
    ctx.beginPath();
    ctx.moveTo(-sp, H);
    ctx.lineTo(-sp, base);
    for (let cell = first; cell * sp - off < W + sp; cell++) {
      const h1 = mistHash(cell, b);
      const h2 = mistHash(cell + 31.7, b);
      const cx = cell * sp - off + (h1 - 0.5) * sp * 0.2;
      ctx.ellipse(cx, base, sp * (0.62 + h2 * 0.26), tall * (0.55 + h1 * 0.45), 0, Math.PI, TAU);
    }
    ctx.lineTo(W + sp, base);
    ctx.lineTo(W + sp, H);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------------------------------------------------------------- the boss lever's light

// Every zone's boss lever keeps one rule: it is lit only while a whistle
// would pull it right now (s.lit) and it has not been thrown (s.used). Lit,
// a paper glow swells on the beat behind the knob inside a silver ring, the
// knob turns paper in a bold outline and swells with it, and two pairs of
// bold sound rings stand steady either side of it. Nothing flickers: the
// beat swell is the motion. Unlit, waiting or thrown, the knob is plain
// silver: no glow, no rings, no swell. Each zone draws its own base and
// handle, calling leverGlow() before the handle and leverKnob() after it.
//   glow, glowSwell   the glow disc's radius at rest, and its swell on the beat
//   rings             how far each ring stands outside the knob
//   swell             how much the lit knob swells on the beat (a fraction)
export const LEVER_LIGHT = Object.freeze({ glow: 22, glowSwell: 6, rings: Object.freeze([10, 19]), swell: 0.16 });

export function leverLit(s) {
  return !s.used && !!s.lit;
}

// The glow behind a lit knob whose middle is (kx, ky).
export function leverGlow(ctx, s, g, kx, ky) {
  if (!leverLit(s)) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(kx, ky, LEVER_LIGHT.glow + LEVER_LIGHT.glowSwell * (g?.beat ?? 0), 0, TAU);
  ctx.fillStyle = alpha(C.paper, 0.92);
  ctx.fill();
  ctx.strokeStyle = C.silver;
  ctx.lineWidth = LINE.small;
  ctx.stroke();
  ctx.restore();
}

// The knob, `knob` px in radius at rest, and the rings round it while lit.
export function leverKnob(ctx, s, g, kx, ky, knob = 9) {
  if (!leverLit(s)) {
    shapeCel(ctx, shape.oval(kx, ky, knob), { fill: C.silver, shade: C.ash, depth: 3, line: LINE.small });
    return;
  }
  const r = knob * (1 + LEVER_LIGHT.swell * (g?.beat ?? 0));
  shapeCel(ctx, shape.oval(kx, ky, r), { fill: C.paper, shade: C.silver, depth: 3.5, line: LINE.big });
  ctx.save();
  ctx.lineCap = "round";
  for (const [lw, color] of [[LINE.small + 4, C.ink], [LINE.small, C.paper]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (const side of [0, Math.PI]) {
      for (const d of LEVER_LIGHT.rings) {
        ctx.moveTo(kx + Math.cos(side - 0.6) * (r + d), ky + Math.sin(side - 0.6) * (r + d));
        ctx.arc(kx, ky, r + d, side - 0.6, side + 0.6);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- the ghost's floor shadow

// The flat shadow an awake ghost casts on the floor under it, the same in
// every zone that has ghosts: its size and darkness say how high the ghost
// floats (o.heightClass), so the player can tell at a glance what to do.
// LOW: a wide dark pool (jump it). HIGH: a medium grey one (slide under
// it). CEILING: a small pale smudge (it floats over the hero: run on). It
// lies on the floor's paper tread, 5 px under the floor's top (o.floorY), a
// crisp core in a faint wider rim, and shrinks a little as the ghost bobs
// up. None while the ghost is whistled at (o.stun) or going up in a puff
// (o.puff); half as dark under a practice ghost (o.soft). Each ghost skin
// calls it first, before anything else it draws. A ghost without a height
// class is taken as HIGH, the engine's default.
//   [half width, half height, ink opacity] for each height class
export const GHOST_SHADOW = Object.freeze({ low: [44, 6, 0.72], high: [28, 4.8, 0.42], ceiling: [13, 3.2, 0.2] });

export function ghostShadow(ctx, o, g) {
  if (typeof o.floorY !== "number" || o.stun > 0 || o.puff > 0) return;
  const cls = o.heightClass === "low" || o.heightClass === "ceiling" ? o.heightClass : "high";
  const [rx, ry, dark] = GHOST_SHADOW[cls];
  const a = o.soft ? dark / 2 : dark;
  const y0 = o.y0 ?? o.cy;
  const k = Math.min(1.15, Math.max(0.85, 1 - (y0 - o.cy) / 120));
  const y = o.floorY + 5;
  ctx.save();
  ctx.fillStyle = alpha(C.ink, a * 0.4);
  ctx.fill(shape.oval(o.x, y, rx * k + 7, ry * k + 1));
  ctx.fillStyle = alpha(C.ink, a);
  ctx.fill(shape.oval(o.x, y, rx * k, ry * k));
  ctx.restore();
}

export { C, TAU, rng, makeLayer, wash, paperTexture, roughStroke };
