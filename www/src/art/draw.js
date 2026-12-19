// Small shared drawing helpers: rounded boxes, puffs, text, stars and the
// note glyph. Same finish as the rest of the kit (see ink.js): uniform
// round-joined lines, flat fills, one crisp shadow shape.
import { PALETTE as C, SERIF } from "./palette.js";
import { LINE, shadowDir, cel } from "./ink.js";

export const TAU = Math.PI * 2;

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// Fill then outline the context's current path: flat fill, round-joined
// line. The default line is the playfield outline (4 px ink).
export function fillStroke(ctx, fill, lw = LINE.prop, stroke = C.ink) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = lw;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

// Trace the outline of two overlapping circles as ONE closed subpath on `t`
// (a context or a Path2D). Returns false, tracing nothing, when they do not
// overlap that way (apart, or one inside the other).
function traceTwoCircles(t, a, b) {
  const [x1, y1, r1] = a;
  const [x2, y2, r2] = b;
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d >= r1 + r2 - 0.5 || d <= Math.abs(r1 - r2) + 0.5) return false;
  const phi = Math.atan2(y2 - y1, x2 - x1);
  const t1 = Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1));
  const t2 = Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2));
  t.moveTo(x1 + Math.cos(phi + t1) * r1, y1 + Math.sin(phi + t1) * r1);
  t.arc(x1, y1, r1, phi + t1, phi - t1 + TAU);
  t.arc(x2, y2, r2, phi + Math.PI + t2, phi + Math.PI - t2 + TAU);
  t.closePath();
  return true;
}

// A bold cartoon puff (smoke, steam, dust, a small cloud) made of circles:
// one flat fill with one clean outline around the whole silhouette.
//   circles   [[x, y, r], ...]
//   fill      flat colour
//   lw        outline width. Ink outlines are at least LINE.small (3 px):
//             a puff is a small playfield thing. Pass 0 for no outline.
//   stroke    outline colour (default ink). Lighter colours keep `lw` as
//             given, for soft background puffs.
//   shade     optional: colour of one crisp shadow crescent, lower right.
// The usual two-circle puff is drawn as a single outline, so it stays clean
// while the caller fades it with globalAlpha (nothing shows through), and it
// allocates nothing: smoke calls this for every puff, every frame.
export function puff(ctx, circles, fill, lw, stroke = C.ink, shade = null) {
  const w = lw > 0 && stroke === C.ink ? Math.max(lw, LINE.small) : lw;
  let big = circles[0];
  for (const c of circles) if (c[2] > big[2]) big = c;
  const d = Math.max(2.5, big[2] * 0.3);
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (circles.length === 2 && traceTwoCircles(ctx, circles[0], circles[1])) {
    ctx.fillStyle = fill;
    ctx.fill();
    if (shade) {
      // A single plain outline: one overlay crescent is exact, even while
      // fading. It covers what the same outline, moved toward the light,
      // does not.
      const [sx, sy] = shadowDir(ctx);
      ctx.save();
      ctx.clip();
      ctx.translate(-sx * d, -sy * d);
      ctx.beginPath();
      ctx.rect(-1e5, -1e5, 2e5, 2e5);
      traceTwoCircles(ctx, circles[0], circles[1]);
      ctx.fillStyle = shade;
      ctx.fill("evenodd");
      ctx.restore();
      ctx.beginPath();
      traceTwoCircles(ctx, circles[0], circles[1]);
    }
    if (w > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    return;
  }
  // Any other arrangement: the silhouette in the outline colour, then the
  // same silhouette, one line width smaller, in the fill colour.
  const inner = new Path2D();
  if (w > 0) {
    const outer = new Path2D();
    for (const [x, y, r] of circles) {
      outer.moveTo(x + r + w / 2, y);
      outer.arc(x, y, r + w / 2, 0, TAU);
    }
    ctx.fillStyle = stroke;
    ctx.fill(outer);
  }
  for (const [x, y, r] of circles) {
    const rr = Math.max(0.5, r - w / 2);
    inner.moveTo(x + rr, y);
    inner.arc(x, y, rr, 0, TAU);
  }
  cel(ctx, inner, { fill, shade, depth: d });
}

// Letter-spaced serif text (canvas letterSpacing is not everywhere yet).
export function spacedText(ctx, text, x, y, size, spacing, opts = {}) {
  const { align = "center", weight = "bold", color = C.paper, italic = false } = opts;
  ctx.font = `${italic ? "italic " : ""}${weight} ${size}px ${SERIF}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let cx = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  chars.forEach((c, i) => {
    ctx.fillText(c, cx, y);
    cx += widths[i] + spacing;
  });
  return total;
}

// A chunky five-point star. Filled: paper with an ink outline (and, on big
// ones, one crisp shadow shape). Empty: just an ash outline.
export function star(ctx, x, y, r, filled, lw = 3) {
  const trace = (t) => {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r : r * 0.5;
      t.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    t.closePath();
  };
  ctx.lineJoin = "round";
  ctx.lineWidth = lw;
  ctx.strokeStyle = filled ? C.ink : C.ash;
  if (filled && r >= 12) {
    const p = new Path2D();
    trace(p);
    cel(ctx, p, { fill: C.paper, shade: C.silver, depth: r * 0.2 });
    ctx.stroke(p);
    return;
  }
  ctx.beginPath();
  trace(ctx);
  if (filled) {
    ctx.fillStyle = C.paper;
    ctx.fill();
  }
  ctx.stroke();
}

// The eighth note, drawn in a 30-unit box: a fat tilted head, a thick stem
// and a heavy flag, all one silhouette.
let notePath = null;
let noteGlint = null;
function buildNote() {
  notePath = new Path2D();
  notePath.ellipse(-3.8, 9.4, 8.8, 6.7, -0.42, 0, TAU);
  notePath.rect(2.6, -17.5, 4.8, 27);
  notePath.moveTo(7.4, -17.5);
  notePath.bezierCurveTo(9.6, -10.2, 20.2, -9.6, 14.6, 6);
  notePath.bezierCurveTo(15.4, -1.2, 11.2, -5.2, 7.4, -6.6);
  notePath.closePath();
  noteGlint = new Path2D();
  noteGlint.ellipse(-7.2, 6.5, 2.7, 1.5, -0.42, 0, TAU);
}

// The note pickup glyph (also used by the HUD and effects): a chunky glyph
// in `fill` with a crisp rim in `outline`, so it reads on any backdrop: the
// rim carries it over dark scenery, the solid glyph over light. `size` is
// the glyph height in px (30 = natural size). Dark glyphs get a small glint
// on the head.
export function noteGlyph(ctx, x, y, size, fill = C.ink, outline = C.paper) {
  if (!notePath) buildNote();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 30, size / 30);
  ctx.lineJoin = "round";
  ctx.strokeStyle = outline;
  ctx.lineWidth = 6.4;
  ctx.stroke(notePath);
  ctx.fillStyle = fill;
  ctx.fill(notePath);
  if (fill === C.ink || fill === C.charcoal) {
    ctx.fillStyle = outline;
    ctx.fill(noteGlint);
  }
  ctx.restore();
}
