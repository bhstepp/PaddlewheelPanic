// The River: harbor docks, barrels, rafts and the Captain's steamboat.
// The game's default docks, crates, barrels and rafts are the River's own.
// The skins here are the pieces whose defaults are placeholders, or that
// have no default look at all: the shelf, the bar, the springboard, the
// boss level's lever and the shallows.
import { drawBackground as sceneryBackground, drawForeground as sceneryForeground, paintShallows } from "../scenery.js";
import { PALETTE as C } from "../palette.js";
import { LINE, rng, cached, shape, cel, shapeCel, ink, rimShade, rope } from "../ink.js";

const TAU = Math.PI * 2;

// A sprite painted once with its anchor at (ox, oy), put down with the
// anchor on (x, y).
function stamp(ctx, key, w, h, ox, oy, x, y, paint) {
  const spr = cached(key, w, h, (c) => {
    c.translate(ox, oy);
    paint(c);
  });
  ctx.drawImage(spr.canvas, x - ox, y - oy, w, h);
}

// ---------------------------------------------------------------- shelf

// A hanging stage: a length of deck board slung on two ropes. It speaks the
// dock's language (a paper tread over a silver face over a flat dark band),
// so it reads as a place to land, and it is lashed the way the rafts are.
// The ropes above it are thin and pale: they only explain why it stays up.
const SHELF = {
  tread: 8, // the paper strip on top
  band: 9, // the flat dark band under the board
  pad: 6, // sprite margin at the sides
  below: 18, // sprite rows under the board (band, lashing ends)
  rope: 3.2, // core width of the ropes it hangs on
  lash: 6, // core width of the lashings round the board (the raft's are the same)
  knot: 10, // how far above the tread each rope is knotted to its lashing
};

const slingInset = (w) => Math.min(26, w * 0.18);

function shelf(ctx, s, g) {
  const { x, y, w } = s;
  const h = s.h ?? 18;
  const slings = [x + slingInset(w), x + w - slingInset(w)];
  for (const rx of slings) rope(ctx, [[rx, -20], [rx, y - SHELF.knot]], SHELF.rope, { casing: C.slate });
  const spr = cached(`river:shelf:${w}:${h}`, w + SHELF.pad * 2, SHELF.knot + h + SHELF.below, (c) => paintShelf(c, w, h));
  ctx.drawImage(spr.canvas, x - SHELF.pad, y - SHELF.knot, spr.w, spr.h);
  // The knots swell on the beat, like the dock's bollards.
  const knot = cached("river:shelf:knot", 24, 18, paintKnot);
  const k = 1 + (g?.beat ?? 0) * 0.16;
  for (const rx of slings) ctx.drawImage(knot.canvas, rx - 12 * k, y - SHELF.knot - 9 * k, 24 * k, 18 * k);
}

// Local coordinates: the board's top left corner is the origin.
function paintShelf(ctx, w, h) {
  const r = rng(w * 7 + 3);
  ctx.translate(SHELF.pad, SHELF.knot);

  ctx.fillStyle = C.charcoal;
  ctx.fillRect(9, h - 2, w - 18, SHELF.band + 2);

  const board = shape.round(0, 0, w, h, 5);
  cel(ctx, board, { fill: C.silver, shade: C.ash, depth: 4 });
  ctx.save();
  ctx.clip(board);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, w, SHELF.tread);
  ctx.restore();
  // The tread's front edge, and a seam or two on the face.
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(1, SHELF.tread);
  ctx.lineTo(w - 1, SHELF.tread);
  for (let sx = r.range(64, 110); sx < w - 50; sx += r.range(110, 170)) {
    ctx.moveTo(sx, SHELF.tread);
    ctx.lineTo(sx, h);
  }
  ctx.stroke();
  ink(ctx, board);

  // The lashings: a fat turn of line round the board under each rope. Their
  // upper ends are hidden by the knots.
  for (const sx of [slingInset(w), w - slingInset(w)]) {
    rope(ctx, [[sx - 2, 5 - SHELF.knot], [sx + 2.5, h * 0.5], [sx - 1.5, h + 8]], SHELF.lash, { core: C.paper });
  }
}

// The knot that joins a rope to its lashing: one fat turn of line, centred
// in a 24 x 18 box.
function paintKnot(ctx) {
  const turn = shape.round(5, 4.5, 14, 9, 4.5);
  cel(ctx, turn, { fill: C.paper, shade: C.silver, depth: 3 });
  ink(ctx, turn, LINE.small);
}

// ---------------------------------------------------------------- bar

// A low beam: an iron lifting beam on a crane chain, with a band of warning
// stripes along its bottom edge. It is dark and heavy, and its top is a
// gable with the shackle at the peak, so nobody takes it for a place to
// stand. The outline's bottom edge is exactly the bar's y.
const BAR = {
  body: 54, // height of the straight part, outline included
  band: 19, // the striped band along the bottom
  stripe: 12, // width of one stripe
  pad: 8, // sprite margin
  pitch: 24, // one ring and one side-on link of chain
  links: 10, // length of the chain sprite, in pitches
  lap: 6, // how far each copy of the chain sprite runs on into the next
};

// How high the gable rises above the straight part.
const barRise = (w) => Math.max(18, Math.min(42, w * 0.3));

function bar(ctx, b, g) {
  const { x, y, w } = b;
  const rise = barRise(w);
  const top = rise + 22; // sprite rows above the straight part: gable and shackle
  const cx = x + w / 2;
  // The crane chain, from above the picture down into the shackle: copies
  // of one length of chain, each lapping over the next so no join shows.
  const run = BAR.pitch * BAR.links;
  const chain = cached("river:bar:chain", 24, run + BAR.lap * 2, paintChain);
  for (let cy = y - BAR.body - rise - 4; cy > -20 - BAR.lap; cy -= run) ctx.drawImage(chain.canvas, cx - 12, cy - run - BAR.lap, chain.w, chain.h);
  // The beam swells on the beat; its bottom edge stays where it is.
  const spr = cached(`river:bar:${w}`, w + BAR.pad * 2, top + BAR.body + 4, (c) => paintBar(c, w, rise, top));
  const k = 1 + (g?.beat ?? 0) * 0.05;
  ctx.save();
  ctx.translate(cx, y);
  ctx.scale(1 / Math.sqrt(k), k);
  ctx.drawImage(spr.canvas, -w / 2 - BAR.pad, -BAR.body - top, spr.w, spr.h);
  ctx.restore();
}

// A length of heavy chain: rings, each with a side-on link hanging in it.
// It starts with the link that hangs from the copy above.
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

// Local coordinates: the top left corner of the straight part is the origin.
function paintBar(ctx, w, rise, top) {
  ctx.translate(BAR.pad, top);
  const cx = w / 2;
  const bottom = BAR.body - 2; // the outline's outer edge is the bar's bottom
  const bandTop = bottom - BAR.band;

  // The shackle at the peak, half behind the plate.
  const shackle = shape.oval(cx, -rise - 2, 7.5, 9);
  ink(ctx, shackle, 8);
  ink(ctx, shackle, 3, C.slate);

  // The beam: one plate, straight below and gabled above.
  const beam = shape.poly([[2, bottom], [2, 8], [cx - 10, 4 - rise], [cx + 10, 4 - rise], [w - 2, 8], [w - 2, bottom]]);
  ctx.fillStyle = C.charcoal;
  ctx.fill(beam);
  ctx.save();
  ctx.clip(beam);
  // One streak of light just inside the edge that faces it: up the side and
  // most of the way along the gable.
  const run = Math.hypot(cx - 12, rise + 4);
  const ux = (cx - 12) / run;
  const uy = -(rise + 4) / run;
  const along = (6.5 + 6.5 * uy) / ux; // where the gable's part starts, level with the side's
  const streak = new Path2D();
  streak.moveTo(8.5, bandTop - 16);
  for (const d of [along, run * 0.62]) streak.lineTo(2 - uy * 6.5 + ux * d, 8 + ux * 6.5 + uy * d);
  ink(ctx, streak, 3, C.slate);
  // The warning band: paper with slanting ink stripes. Inside the lines
  // that frame it, it runs from x0 to x1 and is `tall` high. The stripes are
  // stretched a little to fit, so that one stripe edge runs out exactly at
  // the top left corner and another at the bottom right: the stripes cut
  // across those two corners, and this way each keeps a whole triangle
  // instead of a sliver. The one at the top left is always ink.
  const x0 = 4;
  const x1 = w - 4;
  const base = bottom - 2;
  const tall = base - (bandTop + LINE.detail / 2);
  const count = Math.max(2, Math.round((x1 - x0 + tall) / BAR.stripe));
  const st = (x1 - x0 + tall) / count;
  const start = x1 - (count % 2 ? st : 0); // an ink stripe's left edge, on the band's base line
  ctx.beginPath();
  ctx.rect(0, bandTop, w, BAR.band + 4);
  ctx.clip();
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, bandTop, w, BAR.band + 4);
  ctx.fillStyle = C.ink;
  for (let sx = start - st * 2 * Math.ceil(w / st); sx < w + tall; sx += st * 2) {
    ctx.beginPath();
    ctx.moveTo(sx - 6, base + 6);
    ctx.lineTo(sx + tall + 4, base - tall - 4);
    ctx.lineTo(sx + tall + 4 + st, base - tall - 4);
    ctx.lineTo(sx - 6 + st, base + 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // The band's upper edge, the eye the shackle hangs in, and a row of rivets.
  const edge = new Path2D();
  edge.moveTo(3, bandTop);
  edge.lineTo(w - 3, bandTop);
  ink(ctx, edge, LINE.detail);
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(cx, 17 - rise, 4.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = C.slate;
  const n = Math.max(2, Math.round(w / 34));
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.arc(15 + ((w - 30) * i) / (n - 1), bandTop - 11, 3.2, 0, TAU);
    ctx.fill();
  }
  ink(ctx, beam);
}

// ---------------------------------------------------------------- spring

// A springboard in the dock's own language: a short paper deck plank (a
// paper tread over a charcoal band, one 4 px outline) on a fat ink coil of
// three turns, each with a glint of paper on its upper left, standing in a
// charcoal socket let into the deck's tread. The coil's back half is a thin
// ash line, so the gaps between the turns stay open. The plank gives a
// little on every beat; it is squashed down as it throws the hero, and two
// arcs fly out from each end.
const SPRING = {
  pad: 10, // the plank's height, outline included
  band: 3.5, // the charcoal band along its lower edge, inside the outline
  over: 5, // how far the plank runs past the footprint at each end
  turns: 3,
  rx: 20, // the coil's half width
  ry: 4, // how far a turn is seen from above
  wire: 6,
  socket: [28, 6.5], // the collar's half width and half height
  hole: [21, 4],
  sink: 7, // the collar's centre below the deck line: it lies in the tread
  drop: 12, // how far the plank comes down as it fires
  give: 2, // how far it gives on the beat
  side: 14, // sprite margin at each end
};

function spring(ctx, s, g) {
  const { x } = s;
  const w = s.w ?? 64;
  const base = s.base ?? s.y + (s.h ?? 24);
  const rest = base - s.y; // the plank's top above the deck at rest
  const k = s.squish ?? 0; // 1 as it fires, back to 0 a fifth of a second later
  const off = Math.round(k * SPRING.drop + (g?.beat ?? 0) * SPRING.give);
  const top = rest + 6; // sprite rows above the deck line
  stamp(ctx, `river:spring:${w}:${rest}:${off}`, w + SPRING.side * 2, top + SPRING.sink + 14, SPRING.side, top, x, base, (c) => paintSpring(c, w, rest, off));
  if (k > 0) {
    // Boing: two short arcs at each end, flying out as the plank comes down.
    const out = (1 - k) * 8;
    const cy = base - rest + off + SPRING.pad / 2;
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

// Local coordinates: the footprint's left end on the deck line is the
// origin; the plank's top is `off - rest`.
function paintSpring(ctx, w, rest, off) {
  const cx = w / 2;
  const top = off - rest;
  const [cw, ch] = SPRING.socket;
  const [hw, hh] = SPRING.hole;
  const sy = SPRING.sink;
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
  // The plank: paper over a charcoal band, with a nail at each end.
  const { pad, over, band } = SPRING;
  const plank = shape.round(-over, top, w + over * 2, pad, 4);
  ctx.fillStyle = C.paper;
  ctx.fill(plank);
  ctx.save();
  ctx.clip(plank);
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(-over - 2, top + pad - LINE.prop / 2 - band, w + over * 2 + 4, band + LINE.prop);
  ctx.restore();
  ink(ctx, plank);
  ctx.fillStyle = C.ink;
  const ny = top + (pad - band) / 2;
  for (const u of [0.12, 0.88]) {
    ctx.beginPath();
    ctx.arc(w * u, ny, 1.8, 0, TAU);
    ctx.fill();
  }
}

// The coil from just under the plank (y0) down into the socket (y1): a
// helix seen from a little above, its near half a fat ink wire with a paper
// glint on the upper left of each turn, its far half a thin ash line.
function springCoil(ctx, cx, y0, y1) {
  const { turns, rx, ry, wire } = SPRING;
  const pitch = Math.max(0, y1 - y0 - ry * 2) / turns;
  const steps = turns * 24;
  const at = (i) => {
    const a = (i / 24) * TAU - Math.PI / 2; // i / 24 turns from the top
    return [cx - Math.cos(a) * rx, y0 + ry + (i / 24) * pitch + Math.sin(a) * ry, Math.sin(a) > 0];
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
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
        if (pen) ctx.lineTo(px, py); // on to where the wire turns away
        pen = false;
      }
    }
    ctx.stroke();
  }
  // The glints: a short paper dash along the upper edge of each turn's near
  // half, from its left end toward its lowest point.
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let t = 0; t < turns; t++) {
    for (let i = 6; i <= 11; i++) {
      const [px, py] = at(t * 24 + i);
      if (i === 6) ctx.moveTo(px - 0.4, py - wire * 0.2);
      else ctx.lineTo(px - 0.4, py - wire * 0.2);
    }
  }
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- lever

// The boss level's lever, the one thing that holds the Captain off: a dock
// capstan (a waisted silver drum between two flanges, two turns of ash rope
// round its waist, its shadow side charcoal) with a fat ink handle and a
// paper knob. No paper on top: a lever is not a place to land. No words
// either: while a whistle would pull it, the knob throbs on the beat and two
// rings of sound pulse round it, as on the Manor's trunk lever.
const LEVER = {
  len: 40, // pivot to knob
  pivot: 30, // the pivot's height above the base
  knob: 9,
  arm: 6,
};

// The capstan's silhouette, its foot's middle at the origin, in the
// switch's 44 x 34 box: a cap flange, a waisted drum and a foot flange.
const CAP = { top: -34, cap: -27, foot: -9, half: 20, drum: 15, waist: 11, base: 22 };

function capstanPath() {
  const { top, cap, foot, half, drum, waist, base } = CAP;
  const p = new Path2D();
  p.moveTo(0, top);
  p.arcTo(half, top, half, cap, 4);
  p.arcTo(half, cap, drum, cap, 2.5);
  p.lineTo(drum, cap);
  p.quadraticCurveTo(waist, (cap + foot) / 2, drum, foot);
  p.arcTo(base, foot, base, 0, 3);
  p.arcTo(base, 0, -base, 0, 4);
  p.arcTo(-base, 0, -base, foot, 4);
  p.arcTo(-base, foot, -drum, foot, 3);
  p.lineTo(-drum, foot);
  p.quadraticCurveTo(-waist, (cap + foot) / 2, -drum, cap);
  p.arcTo(-half, cap, -half, top, 2.5);
  p.arcTo(-half, top, half, top, 4);
  p.closePath();
  return p;
}

function paintCapstan(ctx) {
  const body = capstanPath();
  ctx.fillStyle = C.silver;
  ctx.fill(body);
  // The shadow side: a charcoal band down the right of every part.
  rimShade(ctx, body, C.charcoal, 7, 1.5);
  ink(ctx, body);
  // Two turns of rope round the waist, standing proud of it.
  const mid = (CAP.cap + CAP.foot) / 2;
  const hw = CAP.waist + 4;
  const turns = new Path2D();
  for (const ry of [mid - 3.6, mid + 3.6]) turns.addPath(shape.round(-hw, ry - 3.3, hw * 2, 6.6, 3.3));
  ctx.fillStyle = C.ash;
  ctx.fill(turns);
  ink(ctx, turns, LINE.thin);
}

function lever(ctx, s, g) {
  const { x, y } = s;
  stamp(ctx, "river:capstan", 60, 46, 30, 40, x, y, paintCapstan);
  const a = -0.7 + (s.flipped ?? 0) * 1.4;
  const py = y - LEVER.pivot;
  const kx = x + Math.sin(a) * LEVER.len;
  const ky = py - Math.cos(a) * LEVER.len;
  ctx.save();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LEVER.arm;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, py);
  ctx.lineTo(kx, ky);
  ctx.stroke();
  ctx.restore();
  shapeCel(ctx, shape.oval(x, py, 5.5), { fill: C.silver, shade: C.ash, depth: 2.5, line: LINE.small });
  // Lit only while a whistle would pull it right now. Until the engine says
  // so (s.lit), it is lit while it waits within reach ahead of the hero.
  const lit = s.lit ?? (!s.used && !!g?.hero && g.hero.x < x && x - g.hero.x < 500);
  const r = LEVER.knob * (1 + (lit ? 0.16 * (g?.beat ?? 0) : 0));
  if (lit) {
    // A paper glow round the knob.
    ctx.fillStyle = C.paper;
    ctx.beginPath();
    ctx.arc(kx, ky, r + 5, 0, TAU);
    ctx.fill();
  }
  shapeCel(ctx, shape.oval(kx, ky, r), { fill: C.paper, shade: C.silver, depth: 3.5, line: LINE.small });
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

// ---------------------------------------------------------------- shallows

// A sand bar 30 px under the water line, where a missed jump wades instead
// of falling: wet sand seen through clear, shallow water. The near water is
// part of the foreground, painted over everything on the playfield, so the
// sand has to go in with it: the skin hands each sand bar to the
// foreground, which leaves the dark water out over it and paints the sand
// and the clear water there instead (see paintShallows in scenery.js). If
// the game draws a sand bar after the foreground, it is painted at once.
let frame = 0; // counts calls to drawBackground: one per picture
let foreFrame = -1; // the picture whose foreground has been painted
const bars = [];

function shallows(ctx, s, g) {
  if (foreFrame === frame) paintShallows(ctx, [s], 0, g);
  else if (bars.length < 16) bars.push(s);
}

function drawBackground(ctx, camX, g) {
  frame++;
  bars.length = 0;
  sceneryBackground(ctx, camX, g);
}

function drawForeground(ctx, camX, g) {
  sceneryForeground(ctx, camX, g, bars);
  bars.length = 0;
  foreFrame = frame;
}

export default {
  id: "river",
  name: "The River",
  decoKinds: ["lamp", "lifering", "coil"],
  perch: "gull",
  fall: { fx: "splash", text: "SPLASH!" },
  chaser: "steamboat",
  drawBackground,
  drawForeground,
  skins: { shelf, bar, spring, switch: lever, shallows },
};
