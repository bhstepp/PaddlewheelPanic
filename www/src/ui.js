// Title card, HUD, pause screen and hint cards, drawn in code in the
// silent-film intertitle style and in the menus' one frame family
// (screens/common.js): the title and the pause card wear the bold frame, a
// hint card wears it small, and the HUD's readouts are tags (ink pills with
// a paper keyline).
import { PALETTE as C } from "./art/palette.js";
import { TAU, roundRect, spacedText, noteGlyph } from "./art/draw.js";
import { drawHero } from "./art/hero.js";
import { drawBackground } from "./art/scenery.js";
import { instrument } from "./entities/mechanics.js";
import { Dock } from "./entities/dock.js";
import { boldFrame, PAGE, FRAME, button, fitLabel, smallFrame, smallFrameSize, spacedWidth, tag, badge, wordTag } from "./screens/common.js";
import { CONFIG } from "./config.js";

const W = CONFIG.width;
const H = CONFIG.height;

// ---------------------------------------------------------------- rules

function diamond(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fillStyle = C.paper;
  ctx.fill();
}

// The diamond rule under a card's title (the cards draw it too).
export function divider(ctx, x, y, half) {
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - half, y);
  ctx.lineTo(x - 18, y);
  ctx.moveTo(x + 18, y);
  ctx.lineTo(x + half, y);
  ctx.stroke();
  diamond(ctx, x, y, 8);
  diamond(ctx, x - half - 8, y, 4);
  diamond(ctx, x + half + 8, y, 4);
}

// ---------------------------------------------------------------- title

// The iris: an oval window onto the River, with the hero dancing on the end
// of a dock. Its rim echoes the frame: a bold rule and a fine one outside it.
const IRIS = Object.freeze({ x: W / 2, y: 424, rx: 222, ry: 122 });
const TITLE_DOCK = new Dock({ x: 0, y: CONFIG.waterY - 46, w: 420 });
const DOCK_K = 0.72; // the dock and the hero, at this scale
const FEET = 492; // where his feet (the dock's tread) are

export function drawTitle(ctx, t, beat, stats) {
  boldFrame(ctx, PAGE, { color: C.paper, fill: C.ink });

  spacedText(ctx, "PADDLEWHEEL PANIC", W / 2, 146, 78, 9);
  divider(ctx, W / 2, 204, 240);
  spacedText(ctx, "A River Journey in Five Reels", W / 2, 242, 30, 2, { italic: true, weight: "normal" });

  const { x: ix, y: iy, rx, ry } = IRIS;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(ix, iy, rx, ry, 0, 0, TAU);
  ctx.clip();
  // The far shore, small, its river running under the dock.
  ctx.save();
  ctx.translate(ix - 214, FEET + 26 - 0.4 * CONFIG.waterY);
  ctx.scale(0.4, 0.4);
  drawBackground(ctx, t * 60, { beat, time: t });
  ctx.restore();
  // The dock's end, coming in from the left: its tread under his feet, its
  // pilings in the river.
  ctx.save();
  ctx.translate(ix + 56 - DOCK_K * TITLE_DOCK.w, FEET - DOCK_K * TITLE_DOCK.y);
  ctx.scale(DOCK_K, DOCK_K);
  TITLE_DOCK.draw(ctx, { beat });
  ctx.restore();
  // Notes drift up from his tune over the water, clear of him.
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.45 + i / 3) % 1;
    const nx = ix + 84 + i * 44 + Math.sin(k * 6 + i * 2) * 10;
    const ny = FEET - 20 - k * 170;
    ctx.globalAlpha = Math.min(1, k * 6, (1 - k) * 4);
    noteGlyph(ctx, nx, ny, 24 + i * 2, C.ink, C.paper);
  }
  ctx.globalAlpha = 1;
  drawHero(ctx, { x: ix - 40, y: FEET, pose: "dance", t, scale: DOCK_K, beat });
  ctx.restore();
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = FRAME.outer - 1;
  ctx.beginPath();
  ctx.ellipse(ix, iy, rx, ry, 0, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(ix, iy, rx + 9, ry + 9, 0, 0, TAU);
  ctx.stroke();

  // The prompt breathes rather than blinks.
  ctx.save();
  ctx.globalAlpha = 0.72 + 0.28 * Math.cos(t * 2.6) ** 2;
  spacedText(ctx, "TAP TO START", W / 2, 600, 36, 8);
  ctx.restore();
  if (stats && stats.stars > 0) {
    spacedText(ctx, `\u2605 ${stats.stars} / 45  ·  REELS ${stats.reels} / 15`, W / 2, 648, 20, 4, { color: C.silver, weight: "normal" });
  }
}

// ---------------------------------------------------------------- HUD
//
// One row of tags across the top: the notes (with the whistle's ring), the
// distance, the Captain and the pause button. It ends 66 px down, so the
// highest notes (the balloon hops' tops, at y 72) keep their heads in view
// under it, as do the Mountains' boughs (from y 84) and every hook's grip
// (y 200). A short column under the notes tag, left of the hero (the stretch
// he has passed), holds the combo and the instrument he carries.

const HUD = Object.freeze({
  top: 14, // the row's top, under the safe inset
  h: 52, // its tags' height
  side: 22, // in from the safe edges
  notesW: 176,
  distW: 184,
  capW: 276,
  capGap: 14, // between the Captain's tag and the pause button
  rowGap: 10, // between the column's rows
  danger: 0.75, // the Captain's tag lights up past this
});

// The pause button's target: 58 px round the 56 px button, which main.js
// pads by 14 all round, so 86 px (46.6 CSS px on an 844 x 390 phone, 44.7
// on a 667 x 375 one).
export function pauseButtonRect(safe) {
  return { x: W - safe.right - HUD.side - 57, y: safe.top + HUD.top + HUD.h / 2 - 29, w: 58, h: 58 };
}

export function drawHUD(ctx, game, safe) {
  const top = safe.top + HUD.top;
  const cy = top + HUD.h / 2;
  const h = game.hero;
  ctx.save();

  // Notes, round the whistle's ring (full: a whistle is ready).
  const lx = safe.left + HUD.side;
  tag(ctx, lx, top, HUD.notesW, HUD.h);
  const ix = lx + 30;
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = C.slate;
  ctx.beginPath();
  ctx.arc(ix, cy, 17, 0, TAU);
  ctx.stroke();
  const ready = 1 - h.whistleCD / CONFIG.whistleCooldown;
  ctx.strokeStyle = C.paper;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(ix, cy, 17, -Math.PI / 2, -Math.PI / 2 + TAU * ready);
  ctx.stroke();
  noteGlyph(ctx, ix + 1, cy + 1, 22 * (1 + game.beat * 0.1), C.paper, C.ink);
  // Notes collected (the style bonus is no note).
  spacedText(ctx, `\u00D7 ${game.notes}`, lx + 58, cy + 2, 28, 1, { align: "left" });

  // The combo: its count on a badge, whose ring runs down as the combo's
  // time does.
  let row = top + HUD.h + HUD.rowGap;
  if (game.combo >= 2) {
    const r = Math.round(Math.round(22 * 1.7) * 0.62);
    const left = 1 - Math.min(1, game.comboT / CONFIG.comboTimeout);
    wordTag(ctx, lx, row + r, "\u266A", { size: 22, align: "left", count: `\u00D7${game.combo}`, left });
    row += r * 2 + HUD.rowGap;
  }
  // The instrument he carries, its time left, and a drum's BOOMs.
  const pw = h.power;
  if (pw) {
    const ph = 46;
    const py = row + ph / 2;
    tag(ctx, lx, row, HUD.notesW, ph);
    ctx.beginPath();
    ctx.arc(lx + 25, py, 16, 0, TAU);
    ctx.fillStyle = C.paper;
    ctx.fill();
    instrument(ctx, pw.kind, lx + 25, py + 1, 0.56);
    const k = Math.max(0, pw.t / CONFIG.powerTime[pw.kind]);
    const bx = lx + 50;
    const bw = pw.kind === "drum" ? 80 : 106;
    roundRect(ctx, bx, py - 6, bw, 12, 6);
    ctx.fillStyle = C.charcoal;
    ctx.fill();
    roundRect(ctx, bx, py - 6, Math.max(12, bw * k), 12, 6);
    ctx.fillStyle = C.paper;
    ctx.fill();
    if (pw.kind === "drum") badge(ctx, lx + HUD.notesW - 25, py, 18, `\u00D7${pw.uses}`, { size: 20 });
  }

  // Distance.
  tag(ctx, W / 2 - HUD.distW / 2, top, HUD.distW, HUD.h);
  spacedText(ctx, `${game.distanceFt} FT`, W / 2, cy + 2, 28, 3);

  // The Captain: how close he is. Past the danger mark his tag turns
  // paper (the HUD's one accent) and throbs on the beat.
  const pb = pauseButtonRect(safe);
  const mw = HUD.capW;
  const mx = pb.x - HUD.capGap - mw;
  const m = Math.max(0, game.meter / 100);
  const danger = m > HUD.danger;
  ctx.save();
  if (danger) {
    const s = 1 + 0.045 * game.beat;
    ctx.translate(mx + mw / 2, cy);
    ctx.scale(s, s);
    ctx.translate(-(mx + mw / 2), -cy);
  }
  tag(ctx, mx, top, mw, HUD.h, { invert: danger });
  const fg = danger ? C.ink : C.paper;
  spacedText(ctx, "CAPTAIN", mx + 22, cy + 1.5, 16, 2, { align: "left", color: fg });
  const bx = mx + 128;
  const bw = mw - 128 - 22;
  const bh = 18;
  const by = cy - bh / 2;
  roundRect(ctx, bx, by, bw, bh, bh / 2);
  ctx.fillStyle = danger ? C.silver : C.charcoal;
  ctx.fill();
  if (m > 0.01) {
    roundRect(ctx, bx, by, Math.max(bh, bw * Math.min(1, m)), bh, bh / 2);
    ctx.fillStyle = fg;
    ctx.fill();
  }
  // The danger mark: a notch over the bar.
  const dx = bx + bw * HUD.danger;
  ctx.beginPath();
  ctx.moveTo(dx - 5, by - 7);
  ctx.lineTo(dx + 5, by - 7);
  ctx.lineTo(dx, by - 1);
  ctx.closePath();
  ctx.fillStyle = fg;
  ctx.fill();
  roundRect(ctx, bx, by, bw, bh, bh / 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = fg;
  ctx.stroke();
  ctx.restore();

  // Pause button.
  const px = pb.x + pb.w / 2;
  const py = pb.y + pb.h / 2;
  ctx.beginPath();
  ctx.arc(px, py, 28, 0, TAU);
  ctx.fillStyle = C.ink;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(px, py, 24, 0, TAU);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = C.paper;
  ctx.stroke();
  ctx.fillStyle = C.paper;
  roundRect(ctx, px - 10, py - 11, 7, 22, 2);
  ctx.fill();
  roundRect(ctx, px + 3, py - 11, 7, 22, 2);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- hints
//
// A tutorial card: a small framed card (ink, its rules in paper) that hangs
// just under the HUD's top row, between its columns, above the hooks (they
// hang at y 200) and the hero's head on all but the highest jumps. When he
// does rise into it, it fades so he stays in sight. game: for where the
// hero is (optional).

const HINT = Object.freeze({ k: 0.55, size: 24, spacing: 2.5, min: 18, padX: 18, padY: 8 });

export function drawHint(ctx, hintState, coarse, safe = { top: 0, left: 0, right: 0 }, game = null) {
  if (!hintState) return;
  const t = hintState.t;
  // It fades in over its first 0.2 s and out over the last CONFIG.hintFade
  // before it ends (end: when it goes, game.showHint).
  let a = Math.min(1, t * 5, ((hintState.end ?? CONFIG.hintTime) - t) / CONFIG.hintFade);
  if (a <= 0) return;
  const text = coarse ? hintState.hint.text : hintState.hint.desktop;
  ctx.save();
  // Long hints shrink to fit between the HUD's columns (spacing first,
  // then size, to 18 px at the least).
  const f = smallFrameSize(HINT.k);
  const side = Math.max(safe.left, safe.right) + HUD.side + HUD.notesW + 16;
  const room = W - 2 * side - 2 * (f.inset + HINT.padX);
  const [fit, spacing] = fitLabel(ctx, text, room, HINT.size, HINT.spacing);
  const size = Math.max(HINT.min, fit);
  const tw = spacedWidth(ctx, text, size, spacing);
  const w = Math.ceil(tw + 2 * (f.inset + HINT.padX));
  const h = Math.ceil(size + 2 * (f.inset + HINT.padY));
  const x = Math.round(W / 2 - w / 2);
  const y = safe.top + HUD.top + HUD.h + HUD.rowGap;
  if (game) {
    const hero = game.hero;
    const hx = hero.x - game.camX;
    const top = hero.y - CONFIG.heroArtHeight * CONFIG.heroScale;
    const into = Math.min(y + h - top, hx + 45 - x, x + w - (hx - 45)); // how far into the card he reaches
    if (into > 0) a *= 1 - 0.65 * Math.min(1, into / 30);
  }
  ctx.globalAlpha = a;
  smallFrame(ctx, { x, y, w, h }, HINT.k, { color: C.paper, fill: C.ink });
  spacedText(ctx, text, W / 2, y + h / 2 + size * 0.06, size, spacing);
  ctx.restore();
}

// ---------------------------------------------------------------- pause

const PAUSE_BUTTONS = [
  { id: "resume", y: 248 },
  { id: "sound", y: 334 },
  { id: "restart", y: 420 },
  { id: "map", y: 506 },
];

// 60 px pills, 86 px apart; pad 13 makes each an 86 px target (46.6 CSS px
// on an 844 x 390 phone, 44.7 on a 667 x 375 one) that meets the next
// without overlapping it. main.js tests them with inside(), which reads pad.
export function pauseButtons() {
  return PAUSE_BUTTONS.map((b) => ({ id: b.id, x: W / 2 - 170, y: b.y, w: 340, h: 60, pad: 13 }));
}

export function drawPause(ctx, muted) {
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = C.ink;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  // The card: black, in the bold frame, its outer rule on the card's edge.
  ctx.fillStyle = C.ink;
  ctx.fillRect(W / 2 - 300, 90, 600, 530);
  const m = FRAME.inset - FRAME.outer / 2;
  boldFrame(ctx, { x: W / 2 - 300 - m, y: 90 - m, w: 600 + 2 * m, h: 530 + 2 * m }, { color: C.paper });
  spacedText(ctx, "INTERMISSION", W / 2, 168, 44, 8);
  divider(ctx, W / 2, 216, 150);
  const labels = { resume: "RESUME", sound: muted ? "SOUND: OFF" : "SOUND: ON", restart: "RESTART", map: "MAP" };
  for (const b of pauseButtons()) button(ctx, b, labels[b.id], { primary: b.id === "resume", size: 26, spacing: 4 });
}
