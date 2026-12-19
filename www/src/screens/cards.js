// Intertitle cards: the level intro before a run and the result after it.
//
// Both are black cards in the menus' bold frame (boldFrame in common.js, in
// paper), with the diamond rule under the title as their only flourish. The
// intro shows the zone's map medallion at the left of its bill, as the
// booth's NOW SHOWING card does. Each card's lines are laid out as a stack
// of rows, so the block balances whatever lines a card has.
//
// Text keeps to a floor that still reads on a phone held sideways (844 x 390
// shows the 1280 x 720 card at about 0.54): body text 18 px or more, spaced
// capitals 14 px or more, and every line the player has to read in paper or
// silver.
import { PALETTE as C, SERIF } from "../art/palette.js";
import { spacedText, star } from "../art/draw.js";
import { divider } from "../ui.js";
import { CONFIG } from "../config.js";
import { SONGS } from "../music/songs.js";
import { ZONES } from "../zones/index.js";
import { button, boldFrame, PAGE } from "./common.js";
import { zoneVignette } from "./map.js";

const W = CONFIG.width;

function starText(n) {
  return "★".repeat(n) + "☆".repeat(3 - n);
}

// ---------------------------------------------------------------- rows

// One row of a card's stack: its height, the room it keeps above it (from
// the row before), its width, and how to draw it centred on (x, y).
function row(h, gap, w, draw) {
  return { h, gap, w, draw };
}

function fontOf(size, { weight = "bold", italic = false } = {}) {
  return `${italic ? "italic " : ""}${weight} ${size}px ${SERIF}`;
}

// Width of a line of spaced text (as spacedText draws it).
function spacedWidth(ctx, text, size, spacing, opts = {}) {
  ctx.font = fontOf(size, opts);
  let w = spacing * ([...text].length - 1);
  for (const ch of text) w += ctx.measureText(ch).width;
  return w;
}

// A line of spaced text: capitals, or a body line with spacing 1.
function textRow(ctx, text, size, spacing, opts, gap) {
  return row(Math.round(size * 1.15), gap, spacedWidth(ctx, text, size, spacing, opts), (x, y) => spacedText(ctx, text, x, y, size, spacing, opts));
}

// A card's title: big italic serif.
function titleRow(ctx, text, size, gap) {
  ctx.font = fontOf(size, { italic: true });
  return row(size, gap, ctx.measureText(text).width, (x, y) => {
    ctx.font = fontOf(size, { italic: true });
    ctx.fillStyle = C.paper;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  });
}

// The diamond rule under a title (ui.js draws it; half: its half length).
function ruleRow(ctx, half, gap) {
  return row(16, gap, half * 2 + 24, (x, y) => divider(ctx, x, y, half));
}

// Lay rows out top to bottom: the stack's height (from the top of its first
// row to the bottom of its last) and each row's middle, from `top`.
function stackHeight(rows) {
  return rows.reduce((sum, r, i) => sum + r.h + (i ? r.gap : 0), 0);
}

function drawStack(rows, x, top) {
  let y = top;
  rows.forEach((r, i) => {
    if (i) y += r.gap;
    r.draw(x, y + r.h / 2);
    y += r.h;
  });
}

// ---------------------------------------------------------------- intro

// The bill (the card's lines, stacked) sits centred between INTRO.top and
// INTRO.bottom (the buttons' top is 560). The zone's medallion (150 px
// across, drawn at INTRO.med) keeps INTRO.gap px to the left of the bill's
// widest line, at the bill's middle height, and bill and medallion together
// are centred on the page.
const INTRO = { top: 60, bottom: 532, med: 1.25, gap: 44 };
const MED_R = 60 * INTRO.med + 3; // the medallion's radius on the card, its ink ring and paper rim included

export function introButtons() {
  return [
    { id: "play", x: W / 2 + 20, y: 560, w: 240, h: 60, label: "PLAY", primary: true },
    { id: "map", x: W / 2 - 260, y: 560, w: 240, h: 60, label: "MAP" },
  ];
}

export function drawIntro(ctx, def, zone, rec, t, opts = {}) {
  boldFrame(ctx, PAGE, { color: C.paper, fill: C.ink });
  const rows = [];
  rows.push(textRow(ctx, opts.kicker ?? `STOP ${def.id}  ·  ${zone.name.toUpperCase()}`, 20, 5, { color: C.silver }, 0));
  rows.push(titleRow(ctx, def.name, 64, 20));
  rows.push(ruleRow(ctx, 220, 14));
  rows.push(textRow(ctx, opts.blurb ?? zone.blurb, 22, 1, { italic: true, weight: "normal", color: C.silver }, 22));
  rows.push(textRow(ctx, `♪  ${SONGS[zone.song].title}`, 20, 3, { color: C.silver, weight: "normal" }, 14));
  if (def.boss) rows.push(textRow(ctx, "THE CAPTAIN GIVES CHASE!", 24, 5, { color: C.paper }, 30));
  const lines = [];
  if (opts.lines) {
    opts.lines.forEach((l) => lines.push(textRow(ctx, l, 20, 3, { color: C.silver, weight: "normal" }, 14)));
  } else if (rec?.done) {
    lines.push(textRow(ctx, `BEST  ${starText(rec.stars)}  ·  ${rec.notes} NOTES  ·  ${rec.timeSec.toFixed(1)} S`, 20, 3, { color: C.silver, weight: "normal" }, 14));
    lines.push(textRow(ctx, rec.reel ? "FILM REEL FOUND" : "A FILM REEL IS HIDDEN HERE", 18, 3, { color: C.silver, weight: "normal" }, 14));
  } else {
    lines.push(textRow(ctx, "A FILM REEL IS HIDDEN HERE", 18, 3, { color: C.silver, weight: "normal" }, 14));
  }
  if (opts.ghost && !opts.mode) lines.push(textRow(ctx, "YOUR BEST RUN RACES ALONG AS A GHOST", 16, 3, { color: C.silver, weight: "normal" }, 14));
  lines[0].gap = 34;
  rows.push(...lines);

  const zi = ZONES.indexOf(zone);
  const bw = Math.max(...rows.map((r) => r.w));
  const side = zi >= 0 ? MED_R * 2 + INTRO.gap : 0;
  const x = W / 2 + side / 2; // the bill's middle
  const h = stackHeight(rows);
  const top = (INTRO.top + INTRO.bottom - h) / 2;
  if (zi >= 0) medallionOnCard(ctx, zi, x - bw / 2 - INTRO.gap - MED_R, top + h / 2);
  drawStack(rows, x, top);
  for (const b of introButtons()) button(ctx, b, b.label, { primary: b.primary });
}

// The zone's map medallion on the black card, ringed in paper so its ink
// edge stands off the black.
function medallionOnCard(ctx, zi, x, y) {
  ctx.save();
  ctx.fillStyle = C.paper;
  ctx.beginPath();
  ctx.arc(x, y, MED_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  zoneVignette(ctx, zi, x, y, INTRO.med);
}

// ---------------------------------------------------------------- result

export function resultButtons(r, hasNext) {
  const bs = [];
  if (r.won && hasNext) {
    bs.push({ id: "next", x: W / 2 + 140, y: 590, w: 240, h: 56, label: "NEXT", primary: true });
    bs.push({ id: "retry", x: W / 2 - 120, y: 590, w: 240, h: 56, label: "RETRY" });
    bs.push({ id: "map", x: W / 2 - 380, y: 590, w: 240, h: 56, label: "MAP" });
  } else {
    bs.push({ id: "retry", x: W / 2 + 20, y: 590, w: 240, h: 56, label: "RETRY", primary: true });
    bs.push({ id: "map", x: W / 2 - 260, y: 590, w: 240, h: 56, label: "MAP" });
  }
  return bs;
}

// The title and its rule stay put; the block under them sits balanced
// between the rule and the buttons (RESULT.top to RESULT.bottom), whatever
// lines it has.
const RESULT = { title: 112, rule: 164, top: 182, bottom: 572 };

export function drawResultCard(ctx, r, best, isNewBest, t, hasNext) {
  boldFrame(ctx, PAGE, { color: C.paper, fill: C.ink });

  const title = r.won ? (r.daily ? "That's a wrap!" : "You made the landing!") : "The Captain caught you!";
  titleRow(ctx, title, 56, 0).draw(W / 2, RESULT.title);
  divider(ctx, W / 2, RESULT.rule, 220);

  const rows = [];
  if (r.won) {
    const earned = [true, r.ratio >= 0.8, r.clean];
    const labels = ["Reached the landing", "80% of the notes", "No spills, no bumps"];
    // The three stars, each over its label; a star pops in when earned.
    rows.push(
      row(116, 0, 600, (x, y) => {
        for (let i = 0; i < 3; i++) {
          const pop = Math.min(1, Math.max(0, (t - 0.3 - i * 0.35) * 4));
          const filled = earned[i] && pop > 0;
          const s = filled ? 0.6 + pop * 0.4 + Math.sin(Math.min(1, pop) * Math.PI) * 0.25 : 1;
          star(ctx, x + (i - 1) * 200, y - 22, 36 * s, filled, 4);
          spacedText(ctx, labels[i], x + (i - 1) * 200, y + 44, 19, 0.5, {
            italic: true,
            weight: earned[i] ? "bold" : "normal",
            color: earned[i] ? C.paper : C.silver,
          });
        }
      }),
    );
  } else {
    rows.push(textRow(ctx, `${r.distanceFt} FT DOWNRIVER`, 34, 6, { color: C.paper }, 0));
    const line = r.progress > 0.75 ? "So close to the landing…" : r.progress > 0.4 ? "Halfway there. Keep at it!" : "It's a long way. Try again!";
    rows.push(textRow(ctx, line, 22, 1, { italic: true, weight: "normal", color: C.silver }, 12));
  }

  rows.push(textRow(ctx, `NOTES  ${r.collected} OF ${r.totalNotes}`, 24, 4, { color: C.paper }, 30));
  const extras = [];
  if (r.bonus > 0) extras.push(`+${r.bonus} ON THE BEAT`);
  if (r.bestCombo > 1) extras.push(`BEST COMBO ×${r.bestCombo}`);
  extras.push(`TIME ${r.timeSec.toFixed(1)} S`);
  rows.push(textRow(ctx, extras.join("  ·  "), 18, 3, { color: C.silver, weight: "normal" }, 12));
  if (r.reel) rows.push(textRow(ctx, r.reelNew ? "YOU FOUND THE FILM REEL!" : "FILM REEL COLLECTED", 20, 4, { color: C.paper }, 24));

  if (best && best.done) {
    const label = isNewBest ? "NEW BEST!" : "BEST";
    rows.push(
      textRow(ctx, `${label}  ${starText(best.stars)}  ·  ${best.notes} NOTES  ·  ${best.timeSec.toFixed(1)} S`, 19, 3, {
        color: isNewBest ? C.paper : C.silver,
        weight: isNewBest ? "bold" : "normal",
      }, 26),
    );
  }

  const h = stackHeight(rows);
  drawStack(rows, W / 2, (RESULT.top + RESULT.bottom - h) / 2);

  if (t > 0.6) for (const b of resultButtons(r, hasNext)) button(ctx, b, b.label, { primary: b.primary });
}
