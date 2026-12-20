// Shared bits for menu screens: the frame every menu wears, pill buttons
// with hit-testing, star rows.
//
// A button is a chunky pill that stands on its own edge (the "lip"), so it
// reads as something to press:
//   secondary   the page colour inside a 3 px outline
//   primary     filled with the outline colour, with a keyline inside
//   pressed     the face sinks onto its lip (also the look of a chosen toggle)
//   disabled    flat (no lip), faded outline; its label stays readable
// The whole drawing stays inside the rectangle it is given; the tap target
// is that rectangle, padded above and below (TAP_PAD on the map and in the
// booth, the rectangle's own `pad` on the cards; see inside()), so that every
// target is at least 44 CSS px tall on a phone held sideways.
import { PALETTE as C, SERIF } from "../art/palette.js";
import { TAU, roundRect, spacedText, noteGlyph } from "../art/draw.js";
import { CONFIG } from "../config.js";

// ---------------------------------------------------------------- frame
//
// The menus' one frame, as bold as the levels' ink: a thick outer rule, a
// thin inner rule just inside it, and a round boss holding each corner.
// The map wears it in ink on its paper page; the booth and the cards wear
// it in paper on black. No other flourish, apart from the diamond rule under
// a card's title.

export const FRAME = Object.freeze({
  inset: 17, // from the edge of the box to the middle of the outer rule
  outer: 6, // outer rule
  inner: 2.5, // inner rule
  gap: 10.5, // from the middle of the outer rule to the middle of the inner one
  boss: 10, // corner boss radius
  bossAt: 5, // the bosses' centres, in from the outer rule's corners
});

// The whole screen, as a box for boldFrame().
export const PAGE = Object.freeze({ x: 0, y: 0, w: CONFIG.width, h: CONFIG.height });

// How far in from a framed box's edge its content may start: the inner
// edge of the inner rule (28.75 px).
export const FRAME_IN = FRAME.inset + FRAME.gap + FRAME.inner / 2;

// The frame of box r ({ x, y, w, h }: PAGE, or a card), drawn FRAME.inset
// inside the box's edges in `color`, after filling the whole box with
// `fill` when one is given. Everything stays inside the box.
//   boldFrame(ctx, PAGE)                                     the map (ink, on its page)
//   boldFrame(ctx, PAGE, { color: C.paper, fill: C.ink })    a black card filling the screen
export function boldFrame(ctx, r = PAGE, { color = C.ink, fill = null } = {}) {
  const x = r.x + FRAME.inset;
  const y = r.y + FRAME.inset;
  const w = r.w - FRAME.inset * 2;
  const h = r.h - FRAME.inset * 2;
  const g = FRAME.gap;
  const b = FRAME.bossAt;
  ctx.save();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  // Round joins: the outer rule's corners then hide wholly behind the bosses.
  ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = FRAME.outer;
  ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = FRAME.inner;
  ctx.strokeRect(x + g, y + g, w - g * 2, h - g * 2);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const [bx, by] of [[x + b, y + b], [x + w - b, y + b], [x + b, y + h - b], [x + w - b, y + h - b]]) {
    ctx.moveTo(bx + FRAME.boss, by);
    ctx.arc(bx, by, FRAME.boss, 0, TAU);
  }
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- buttons

// padY widens the target above and below (pills are wide but short, so
// they get extra room where the layout leaves it; see TAP_PAD). Without
// padY, a rectangle's own `pad` is used: the cards' buttons carry theirs, so
// every caller that tests them gets the taller target.
export function inside(x, y, r, padY = r.pad ?? 0) {
  return x >= r.x && x <= r.x + r.w && y >= r.y - padY && y <= r.y + r.h + padY;
}

// Extra tap room above and below the pill buttons of the map and the booth:
// a 46 px pill becomes an 82 px target (44 CSS px at 844 x 390).
export const TAP_PAD = 18;

const OUTLINE = 3;

// The largest size and spacing (at most the ones asked for) at which a label
// of bold capitals fits `maxW`: spacing gives way first, then size.
// Memoised per label.
const fits = new Map();
export function fitLabel(ctx, label, maxW, size, spacing, italic = false) {
  const key = `${label}|${Math.round(maxW)}|${size}|${spacing}|${italic}`;
  let v = fits.get(key);
  if (v) return v;
  let s = size;
  let sp = spacing;
  for (let k = 0; k < 24; k++) {
    ctx.font = `${italic ? "italic " : ""}bold ${s}px ${SERIF}`;
    let w = sp * ([...label].length - 1);
    for (const ch of label) w += ctx.measureText(ch).width;
    if (w <= maxW || s <= 10) break;
    if (sp > 1) sp = Math.max(1, sp - 1);
    else s -= 1;
  }
  v = [s, sp];
  if (fits.size > 400) fits.clear();
  fits.set(key, v);
  return v;
}

// A pill button. style: "dark" (ink on a paper page) or "light" (paper on
// black cards). Options: primary, disabled, pressed, size, spacing, italic
// (for names, such as song titles; commands are spaced capitals).
export function button(ctx, r, label, { style = "light", primary = false, disabled = false, pressed = false, size = 24, spacing = 4, italic = false } = {}) {
  const onPaper = style !== "light";
  const line = onPaper ? C.ink : C.paper; // outline, primary fill
  const ground = onPaper ? C.paper : C.ink; // secondary fill, primary label
  const side = onPaper ? C.ink : C.slate; // the lip under the face
  const faded = onPaper ? C.ash : C.slate; // a disabled pill's outline
  // A disabled pill's label is dimmer than an enabled one but still easy to
  // read (it can say what unlocks it): slate on paper, ash on black.
  const fadedLabel = onPaper ? C.slate : C.ash;
  const lip = Math.max(3, Math.min(5, Math.round(r.h * 0.09)));
  const down = pressed || disabled;
  const fh = r.h - lip;
  const fy = r.y + (down ? lip : 0);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineWidth = OUTLINE;
  if (!down) {
    roundRect(ctx, r.x, r.y + lip, r.w, fh, fh / 2);
    ctx.fillStyle = side;
    ctx.fill();
    ctx.strokeStyle = side;
    ctx.stroke();
  }
  roundRect(ctx, r.x, fy, r.w, fh, fh / 2);
  ctx.fillStyle = primary && !disabled ? line : ground;
  ctx.fill();
  ctx.strokeStyle = disabled ? faded : line;
  ctx.stroke();
  if (primary && !disabled) {
    // The keyline: a ticket's inner rule, in the page colour.
    const k = 5;
    roundRect(ctx, r.x + k, fy + k, r.w - k * 2, fh - k * 2, fh / 2 - k);
    ctx.lineWidth = 2;
    ctx.strokeStyle = ground;
    ctx.stroke();
  }
  const color = disabled ? fadedLabel : primary ? ground : line;
  const [s, sp] = fitLabel(ctx, label, r.w - fh * 0.9, size, spacing, italic);
  spacedText(ctx, label, r.x + r.w / 2, fy + fh / 2 + s * 0.05, s, sp, { color, italic });
  ctx.restore();
}

// A film reel: a disc with five holes and a hub, in `fill`, on a rim of
// `rim` (the page colour, so it stands off whatever it overlaps). spin in
// radians.
export function reelIcon(ctx, x, y, r, { fill = C.ink, rim = C.paper, spin = 0 } = {}) {
  ctx.save();
  if (rim) {
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(x, y, r + Math.max(2, r * 0.22), 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  for (let i = 0; i < 5; i++) {
    const a = spin + (i * TAU) / 5 - Math.PI / 2;
    const hx = x + Math.cos(a) * r * 0.55;
    const hy = y + Math.sin(a) * r * 0.55;
    ctx.moveTo(hx + r * 0.2, hy);
    ctx.arc(hx, hy, r * 0.2, 0, TAU, true);
  }
  ctx.moveTo(x + r * 0.1, y);
  ctx.arc(x, y, r * 0.1, 0, TAU, true);
  ctx.fill("evenodd");
  ctx.restore();
}

// Three stars in a row centred on (x, y), the first n filled. dark: on a
// paper page (ink stars, empty ones paper with an ash rim); otherwise on a
// black card (paper stars, empty ones charcoal with a slate rim).
export function starRow(ctx, x, y, n, r = 9, dark = false) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, r * 0.26);
  for (let i = 0; i < 3; i++) {
    const sx = x + (i - 1) * r * 2.3;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 === 0 ? r : r * 0.5;
      ctx.lineTo(sx + Math.cos(a) * rr, y + 0.06 * r + Math.sin(a) * rr);
    }
    ctx.closePath();
    const full = i < n;
    if (dark) {
      ctx.fillStyle = full ? C.ink : C.paper;
      ctx.strokeStyle = full ? C.ink : C.ash;
    } else {
      ctx.fillStyle = full ? C.paper : C.charcoal;
      ctx.strokeStyle = full ? C.paper : C.slate;
    }
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- play screen
//
// The play screen's members of the family. The HUD's readouts and the words
// that pop about the hero are tags: ink pills with a paper keyline just
// inside the edge (the ink carries them over light scenery, the keyline over
// dark). A count rides on a round paper badge with an ink ring. A hint card
// wears the frame at a smaller scale.

// The frame at scale k (0 < k < 1) in box r, for small cards: the gap and
// the bosses shrink with k, but the outer rule stays bold (4 px, a prop's
// line, at the least) and the inner one 2 px at the least. The outer rule's
// outer edge lies `edge` px inside r, so a card filled with `fill` keeps a
// thin margin that parts the rule from whatever lies behind the card.
export function smallFrame(ctx, r, k, { color = C.paper, fill = null, edge = 4 } = {}) {
  const f = smallFrameSize(k, edge);
  const x = r.x + f.m;
  const y = r.y + f.m;
  const w = r.w - f.m * 2;
  const h = r.h - f.m * 2;
  ctx.save();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = f.outer;
  ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = f.inner;
  ctx.strokeRect(x + f.gap, y + f.gap, w - f.gap * 2, h - f.gap * 2);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const [bx, by] of [[x + f.at, y + f.at], [x + w - f.at, y + f.at], [x + f.at, y + h - f.at], [x + w - f.at, y + h - f.at]]) {
    ctx.moveTo(bx + f.boss, by);
    ctx.arc(bx, by, f.boss, 0, TAU);
  }
  ctx.fill();
  ctx.restore();
}

// smallFrame()'s measures. inset: how far in from the box's edge its
// content may start (the inner rule's inner edge).
export function smallFrameSize(k, edge = 4) {
  const outer = Math.max(4, FRAME.outer * k);
  const inner = Math.max(2, FRAME.inner * k);
  const gap = Math.max(FRAME.gap * k, (outer + inner) / 2 + 3);
  const m = edge + outer / 2; // from the box's edge to the outer rule's middle
  return { outer, inner, gap, m, boss: Math.max(5, FRAME.boss * k), at: FRAME.bossAt * k, inset: m + gap + inner / 2 };
}

// The keyline's width and how far inside a tag's edge it runs.
export const KEYLINE = Object.freeze({ width: 2.5, inset: 4 });

// A tag: an ink pill (round ends) with a paper keyline. invert: a paper pill
// with an ink rim and an ink keyline, the HUD's one accent (the Captain in
// striking distance). tail: the x of the right foot of a speech tail on the
// pill's lower edge (see TAIL): the tag is then something the hero says.
export function tag(ctx, x, y, w, h, { invert = false, tail = null } = {}) {
  const ground = invert ? C.paper : C.ink;
  const line = invert ? C.ink : C.paper;
  const k = KEYLINE.inset;
  ctx.save();
  if (tail !== null) {
    // One outline round the pill and its tail, and the keyline follows it in,
    // into the tail too: stroked inside the outline, paper out to the
    // keyline's inner edge, then the ground colour back up to its outer edge.
    const p = tailPill(x, y, w, h, tail);
    ctx.fillStyle = ground;
    ctx.fill(p);
    ctx.clip(p);
    ctx.lineJoin = "round";
    ctx.strokeStyle = line;
    ctx.lineWidth = 2 * (k + KEYLINE.width / 2);
    ctx.stroke(p);
    ctx.strokeStyle = ground;
    ctx.lineWidth = 2 * (k - KEYLINE.width / 2);
    ctx.stroke(p);
    ctx.restore();
    return;
  }
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = ground;
  ctx.fill();
  if (invert) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
  }
  roundRect(ctx, x + k, y + k, w - k * 2, h - k * 2, h / 2 - k);
  ctx.lineWidth = KEYLINE.width;
  ctx.strokeStyle = line;
  ctx.stroke();
  ctx.restore();
}

// A speech tail: a wedge `w` px wide where it leaves a tag's lower edge,
// `len` px long, leaning down and to the right at `angle` (toward the hero:
// he always stands to the right of what he says).
export const TAIL = Object.freeze({ w: 12, len: 14, angle: 0.7 });

// The outline of a pill with a speech tail whose right foot is at x = foot
// on its lower edge, as one closed path.
function tailPill(x, y, w, h, foot) {
  const r = h / 2;
  const b1 = Math.min(foot, x + w - r);
  const b0 = Math.max(x + r, b1 - TAIL.w);
  const mid = (b0 + b1) / 2;
  const p = new Path2D();
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  p.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  p.lineTo(b1, y + h);
  p.lineTo(mid + Math.cos(TAIL.angle) * TAIL.len, y + h + Math.sin(TAIL.angle) * TAIL.len);
  p.lineTo(b0, y + h);
  p.lineTo(x + r, y + h);
  p.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5);
  p.closePath();
  return p;
}

// A count on a round paper badge with a 3 px ink ring, centred at (x, y),
// r its outer radius. left (0..1): how much of the ring stays ink, from the
// top round clockwise; the rest turns slate (a combo's time running out).
export function badge(ctx, x, y, r, text, { size = Math.round(r * 1.02), left = 1 } = {}) {
  const ring = 3;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r - ring / 2, 0, TAU);
  ctx.fillStyle = C.paper;
  ctx.fill();
  ctx.lineWidth = ring;
  ctx.strokeStyle = C.ink;
  ctx.stroke();
  if (left < 1) {
    const a0 = -Math.PI / 2 + TAU * Math.max(0, left);
    ctx.beginPath();
    ctx.arc(x, y, r - ring / 2, a0, Math.PI * 1.5);
    ctx.strokeStyle = C.slate;
    ctx.stroke();
  }
  // "×" sits a little smaller than the figure after it.
  const m = /^\u00D7(.*)$/.exec(text);
  if (m) {
    const xs = Math.round(size * 0.8);
    ctx.font = `bold ${size}px ${SERIF}`;
    const wn = ctx.measureText(m[1]).width;
    ctx.font = `bold ${xs}px ${SERIF}`;
    const wx = ctx.measureText("\u00D7").width;
    const x0 = x - (wn + wx) / 2;
    spacedText(ctx, "\u00D7", x0, y + size * 0.08, xs, 0, { align: "left", color: C.ink });
    spacedText(ctx, m[1], x0 + wx, y + size * 0.05, size, 0, { align: "left", color: C.ink });
  } else {
    spacedText(ctx, text, x, y + size * 0.05, size, 0, { color: C.ink });
  }
  ctx.restore();
}

// Width of `text` in spaced bold capitals (as spacedText draws it).
export function spacedWidth(ctx, text, size, spacing) {
  ctx.font = `bold ${size}px ${SERIF}`;
  const chars = [...text];
  let w = spacing * (chars.length - 1);
  for (const ch of chars) w += ctx.measureText(ch).width;
  return w;
}

// A word on a tag: spaced paper capitals, a leading "\u266A" drawn as the
// game's note glyph, and a count (such as "\u00D73") on a badge that rides
// the tag's right end. The group is drawn about anchor x (align "left",
// "center" or "right": its left edge, middle or right edge there), centred
// on y. left: as for badge(). tail: a speech tail under the tag's right end
// (just short of the badge), for a word the hero says. Returns the group's
// width.
export function wordTag(ctx, x, y, text, { size = 22, spacing = 2, align = "center", count = null, left = 1, tail = false } = {}) {
  const L = tagLayout(ctx, text, size, spacing, count);
  const x0 = align === "left" ? x : align === "right" ? x - L.full : x - L.full / 2;
  tag(ctx, x0, y - L.h / 2, L.tw, L.h, { tail: tail ? x0 + L.foot : null });
  let cx = x0 + L.pad;
  if (L.note) {
    noteGlyph(ctx, cx + L.nw * 0.4, y - size * 0.02, size * 1.04, C.paper, C.ink);
    cx += L.nw + L.gap;
  }
  if (L.word) spacedText(ctx, L.word, cx, y + size * 0.06, size, spacing, { align: "left" });
  if (count) badge(ctx, x0 + L.tw - L.r * 0.25, y, L.r, count, { left });
  return L.full;
}

// The width wordTag() would draw.
export function wordTagWidth(ctx, text, { size = 22, spacing = 2, count = null } = {}) {
  return tagLayout(ctx, text, size, spacing, count).full;
}

function tagLayout(ctx, text, size, spacing, count) {
  const h = Math.round(size * 1.7);
  const pad = h * 0.48;
  let word = text;
  let note = false;
  if (word.startsWith("\u266A")) {
    note = true;
    word = word.slice(1).trim();
  }
  const nw = note ? size * 0.74 : 0; // the glyph's width
  const gap = note && word ? size * 0.62 : 0;
  const ww = word ? spacedWidth(ctx, word, size, spacing) : 0;
  const r = count ? Math.round(h * 0.62) : 0; // the badge's radius
  // The badge's centre sits r / 4 in from the tag's right end, a clear step
  // after the word.
  const tw = pad + nw + gap + ww + (count ? r * 1.25 + (word ? 6 : 14) : pad);
  // A speech tail's right foot: where the round right end begins, or, under
  // a badge, 3 px short of where the badge crosses the tag's lower edge.
  const foot = count ? tw - r * 0.25 - Math.sqrt(Math.max(0, r * r - (h * h) / 4)) - 3 : tw - h / 2;
  return { h, pad, word, note, nw, gap, r, tw, foot, full: tw + (count ? r * 0.75 : 0) };
}
