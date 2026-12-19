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
import { TAU, roundRect, spacedText } from "../art/draw.js";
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
