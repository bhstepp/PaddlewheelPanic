// The River: harbor docks, barrels, rafts and the Captain's steamboat.
// The game's default props are the River's own, so the only skins here are
// the two pieces that have no default look of their own: the shelf and the
// bar.
import { drawBackground, drawForeground } from "../scenery.js";
import { PALETTE as C } from "../palette.js";
import { LINE, rng, cached, shape, cel, ink, rope } from "../ink.js";

const TAU = Math.PI * 2;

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

export default {
  id: "river",
  name: "The River",
  decoKinds: ["lamp", "lifering", "coil"],
  perch: "gull",
  fall: { fx: "splash", text: "SPLASH!" },
  chaser: "steamboat",
  drawBackground,
  drawForeground,
  skins: { shelf, bar },
};
