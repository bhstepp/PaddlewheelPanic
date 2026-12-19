// Musical notes: collectibles floating in arcs.
import { noteGlyph } from "../art/draw.js";

// Drawn height of the glyph, in px. (Collecting is decided by the hero's
// box in game.js, not by this.)
const SIZE = 34;

export class Note {
  constructor(o) {
    this.type = "note";
    this.x = o.x;
    this.y = o.y;
    this.collected = false;
    this.phase = (o.x * 0.021) % (Math.PI * 2);
  }

  update() {}

  // A chunky ink note with a paper rim: it bobs, rocks, and bounces on the
  // beat (a quick stretch up, then back).
  draw(ctx, g) {
    if (this.collected) return;
    const bob = Math.sin(g.time * 3 + this.phase) * 4;
    const k = g.beat;
    ctx.save();
    ctx.translate(this.x, this.y + bob - k * 3);
    ctx.rotate(Math.sin(g.time * 2 + this.phase) * 0.15);
    ctx.scale(1 + k * 0.06, 1 + k * 0.18);
    noteGlyph(ctx, 0, 0, SIZE);
    ctx.restore();
  }
}
