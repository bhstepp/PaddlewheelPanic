// Musical notes: collectibles floating in arcs.
import { PALETTE as C } from "../art/palette.js";
import { noteGlyph } from "../art/draw.js";

// Drawn height of the glyph, in px. (Collecting is decided by the hero's
// box in game.js, not by this.)
const SIZE = 34;

// The glint on a prize-chord note (o.prize): a four-point paper sparkle in
// a thin ink line, off the note's upper left (the side the light comes
// from), clear of the flag of the note before it in the chord. It swells
// on every beat, so a greedy player spots the chord from a screen away.
const GLINT = { x: -8, y: -26, r: 9.5, swell: 0.4, waist: 0.26, line: 2.6 };

export class Note {
  constructor(o) {
    this.type = "note";
    this.x = o.x;
    this.y = o.y;
    this.collected = false;
    this.prize = !!o.prize; // one of a prize chord's three notes: drawn with a glint
    this.phase = (o.x * 0.021) % (Math.PI * 2);
  }

  update() {}

  // A chunky ink note with a paper rim: it bobs, rocks, and bounces on the
  // beat (a quick stretch up, then back). Alt notes look like any other.
  draw(ctx, g) {
    if (this.collected) return;
    const bob = Math.sin(g.time * 3 + this.phase) * 4;
    const k = g.beat ?? 0;
    ctx.save();
    ctx.translate(this.x, this.y + bob - k * 3);
    ctx.rotate(Math.sin(g.time * 2 + this.phase) * 0.15);
    ctx.save();
    ctx.scale(1 + k * 0.06, 1 + k * 0.18);
    noteGlyph(ctx, 0, 0, SIZE);
    ctx.restore();
    if (this.prize) glint(ctx, GLINT.x, GLINT.y, GLINT.r * (1 + GLINT.swell * k));
    ctx.restore();
  }
}

// A four-point sparkle centred on (x, y), its points r from the centre:
// paper, outlined from behind so the line only grows outward and the thin
// points keep their paper.
function glint(ctx, x, y, r) {
  const k = r * GLINT.waist;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + k, y - k, x + r, y);
  ctx.quadraticCurveTo(x + k, y + k, x, y + r);
  ctx.quadraticCurveTo(x - k, y + k, x - r, y);
  ctx.quadraticCurveTo(x - k, y - k, x, y - r);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = GLINT.line * 2;
  ctx.strokeStyle = C.ink;
  ctx.stroke();
  ctx.fillStyle = C.paper;
  ctx.fill();
}
