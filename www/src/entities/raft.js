// Rafts drift slowly up and down the river current.
import { PALETTE as C } from "../art/palette.js";
import { LINE, cached, shape, cel, shapeCel, ink, rope } from "../art/ink.js";

export class Raft {
  constructor(o) {
    this.type = "raft";
    this.baseX = o.x;
    this.x = o.x;
    this.y = o.y ?? 570;
    this.baseY = this.y;
    this.w = o.w ?? 170;
    this.h = 40;
    this.drift = o.drift ?? 36;
    this.phase = o.phase ?? 0;
    this.speed = o.speed ?? 0.9;
    this.solid = "top";
    this.safe = false;
    this.dx = 0;
    this.dy = 0;
  }

  update(dt, g) {
    const nx = this.baseX + Math.sin(g.time * this.speed + this.phase) * this.drift;
    const ny = this.baseY + Math.sin(g.time * 2.1 + this.phase) * 2.5;
    this.dx = nx - this.x;
    this.dy = ny - this.y;
    this.x = nx;
    this.y = ny;
  }

  draw(ctx) {
    // Two variants, picked by where the raft starts.
    const odd = Math.abs(Math.round(this.baseX)) % 2;
    const spr = cached(`raft:${this.w}:${odd}`, this.w + 12, this.h + 12, (c) => paintRaft(c, this.w, odd));
    ctx.drawImage(spr.canvas, this.x - 6, this.y - 6, spr.w, spr.h);
  }
}

// A raft of fat logs, seen from the side and a little from above: the
// paper tops of the logs you stand on, one big silver log across the front
// with its cut end showing, and two rope lashings.
function paintRaft(ctx, w, odd) {
  ctx.translate(6, 6);
  // The deck: the tops of two logs behind the front one, of uneven length.
  const far = shape.round(odd ? 2 : 10, 0, w - 12, 13, 6.5);
  const mid = shape.round(odd ? 10 : 0, 7, w - 10, 13, 6.5);
  shapeCel(ctx, far, { fill: C.paper });
  shapeCel(ctx, mid, { fill: C.paper });

  // The front log: round at the far end, its cut face at the near end.
  const y0 = 13;
  const lh = 25;
  const cy = y0 + lh / 2;
  const fx = w - 9; // centre of the cut face
  const log = new Path2D();
  log.moveTo(lh / 2, y0);
  log.lineTo(fx, y0);
  log.ellipse(fx, cy, 7.5, lh / 2, 0, -Math.PI / 2, Math.PI / 2);
  log.lineTo(lh / 2, y0 + lh);
  log.arc(lh / 2, cy, lh / 2, Math.PI / 2, -Math.PI / 2);
  log.closePath();
  cel(ctx, log, { fill: C.silver, shade: C.ash, depth: 8, bounds: [0, y0, w, lh] });
  // One shine along the top of the log.
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(lh * 0.5, y0 + 7);
  ctx.lineTo(w * 0.2, y0 + 7);
  ctx.moveTo(w * 0.36, y0 + 7);
  ctx.lineTo(w * 0.64, y0 + 7);
  ctx.stroke();
  ink(ctx, log);
  // The cut face with one growth ring.
  const face = shape.oval(fx, cy, 7.5, lh / 2);
  shapeCel(ctx, face, { fill: C.paper });
  ink(ctx, shape.oval(fx, cy, 2.6, 5), LINE.thin);

  // Rope lashings round the whole bundle.
  for (const lx of [w * 0.27, w * 0.73]) {
    rope(ctx, [[lx - 3, 2], [lx + 3.5, 19], [lx - 2, y0 + lh]], 6, { core: C.paper });
  }
}
