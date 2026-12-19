// Rafts drift slowly up and down the river current.
import { PALETTE as C } from "../art/palette.js";
import { LINE, cached, shape, shapeCel, ink, inkBehind, rope } from "../art/ink.js";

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

const WET = 11; // height of the raft's dark band (the water hides the last few px of it)

// A raft of fat logs, seen from the side and a little from above. It reads
// the way a dock does, top to bottom: a PAPER tread (the lit tops of the
// logs you land on), a silver face (the big log across the front, its cut
// end showing) and a dark band where it sits in the water.
function paintRaft(ctx, w, odd) {
  ctx.translate(6, 6);
  const y0 = 16; // top of the front log
  const lh = 22;
  const cy = y0 + lh / 2;
  const fx = w - 9; // centre of the cut face

  // The deck: the tops of two logs of uneven length behind the front one,
  // under ONE outline, so the top of the raft is a single band of paper.
  // The nearer log's top edge shows for a short way at each end, where it
  // passes in front of the farther one: that is all that says "two logs".
  const fx0 = odd ? 2 : 10; // the farther log's left end
  const mx0 = odd ? 10 : 2; // the nearer log's left end
  const fw = w - 14;
  const mw = w - 12;
  const far = shape.round(fx0, 2, fw, 12, 6);
  const mid = shape.round(mx0, 8, mw, 11, 5.5);
  inkBehind(ctx, far);
  inkBehind(ctx, mid);
  ctx.fillStyle = C.paper;
  ctx.fill(far);
  ctx.fill(mid);
  const seam = new Path2D();
  if (odd) {
    // Left: the nearer log's end, rounding up into its top edge.
    seam.arc(mx0 + 5.5, 13.5, 5.5, Math.PI, -Math.PI / 2);
    seam.lineTo(mx0 + 22, 8);
    // Right: its top edge, running out from under the farther log's end.
    seam.moveTo(fx0 + fw - 16, 8);
    seam.lineTo(fx0 + fw, 8);
  } else {
    seam.moveTo(fx0, 8);
    seam.lineTo(fx0 + 16, 8);
    seam.moveTo(mx0 + mw - 22, 8);
    seam.arc(mx0 + mw - 5.5, 13.5, 5.5, -Math.PI / 2, 0);
  }
  ink(ctx, seam, LINE.detail);

  // The front log: round at the far end, its cut face at the near end.
  const log = new Path2D();
  log.moveTo(lh / 2, y0);
  log.lineTo(fx, y0);
  log.ellipse(fx, cy, 7.5, lh / 2, 0, -Math.PI / 2, Math.PI / 2);
  log.lineTo(lh / 2, y0 + lh);
  log.arc(lh / 2, cy, lh / 2, Math.PI / 2, -Math.PI / 2);
  log.closePath();
  ctx.fillStyle = C.silver;
  ctx.fill(log);
  // Its wet underside: one flat dark band along the waterline.
  ctx.save();
  ctx.clip(log);
  ctx.fillStyle = C.charcoal;
  ctx.fillRect(-2, y0 + lh - WET, w + 4, WET + 2);
  ctx.restore();
  // One shine along the top of the log.
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 3.5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(lh * 0.55, y0 + 5.5);
  ctx.lineTo(w * 0.2, y0 + 5.5);
  ctx.moveTo(w * 0.36, y0 + 5.5);
  ctx.lineTo(w * 0.64, y0 + 5.5);
  ctx.stroke();
  ink(ctx, log);
  // The cut face with one growth ring.
  const face = shape.oval(fx, cy, 7.5, lh / 2);
  shapeCel(ctx, face, { fill: C.paper });
  ink(ctx, shape.oval(fx, cy, 2.6, 4.6), LINE.thin);

  // Rope lashings round the whole bundle.
  for (const lx of [w * 0.27, w * 0.73]) {
    rope(ctx, [[lx - 3, 3], [lx + 3.5, 20], [lx - 2, y0 + lh]], 6, { core: C.paper });
  }

  // A lick of foam where each end meets the water.
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  for (const ex of [8, w - 8]) {
    ctx.beginPath();
    ctx.ellipse(ex, y0 + lh - 6.5, 13, 5, 0, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }
}
