// Crates: solid boxes; stack them to make steps.
import { PALETTE as C, SERIF } from "../art/palette.js";
import { LINE, rng, cached, shape, ink } from "../art/ink.js";

// One short stencil word on some crates.
const LABELS = ["SUGAR", "COTTON", "CORN", "RICE", "SOAP", "TEA"];

export class Crate {
  constructor(o) {
    this.type = "crate";
    this.x = o.x;
    this.y = o.y - (o.h ?? 80); // level data gives the bottom (what it rests on)
    this.w = o.w ?? 80;
    this.h = o.h ?? 80;
    this.solid = "full";
    this.safe = true;
    this.breakable = !!o.breakable; // a drum BOOM or a washboard dash smashes it
    this.broken = false;
    this.seed = o.x * 7 + this.y;
    this.dx = 0;
    this.dy = 0;
  }

  update() {}

  reset() {
    if (this.breakable) {
      this.broken = false;
      this.solid = "full";
    }
  }

  draw(ctx, g) {
    if (this.broken) return;
    const sk = g?.theme?.skins?.block;
    if (sk) return sk(ctx, this, g);
    // The key carries everything the sprite depends on: sprites outlive the
    // level, and a breakable crate must never be drawn as a solid one.
    const key = `crate:${this.x}:${this.y}:${this.w}:${this.h}:${this.breakable}`;
    const spr = cached(key, this.w + 8, this.h + 8, (c) => paintCrate(c, this.w, this.h, this.x * 7 + this.y, this.breakable));
    ctx.drawImage(spr.canvas, this.x - 4, this.y - 4, spr.w, spr.h);
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// A chunky crate: silver frame boards round a paper panel, the two boards
// on the shadow side one tone darker, a nail in each corner, and ONE thing
// on the panel: an X brace, or a stencil word.
// A breakable crate (a drum BOOM or a dash smashes it) is a rickety one: a
// dark, empty inside behind a few loose slats, cracked from top to bottom.
function paintCrate(ctx, w, h, seed, breakable) {
  const r = rng(seed);
  ctx.translate(4, 4);
  const f = Math.round(clamp(Math.min(w, h) * 0.135, 8, 12)); // frame board width
  const box = shape.round(0, 0, w, h, 5);
  const iw = w - 2 * f;
  const ih = h - 2 * f;
  const panel = shape.rect(f, f, iw, ih);

  // Frame: silver, with the bottom and right boards in shadow and a paper
  // edge along the top, where you land.
  ctx.fillStyle = C.silver;
  ctx.fill(box);
  ctx.save();
  ctx.clip(box);
  ctx.fillStyle = C.ash;
  ctx.fillRect(0, h - f, w, f);
  ctx.fillRect(w - f, 0, f, h);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, w, 4.5);
  ctx.restore();

  ctx.save();
  ctx.clip(panel);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  if (breakable) {
    paintSlats(ctx, r, f, iw, ih);
  } else {
    ctx.fillStyle = C.paper;
    ctx.fillRect(f, f, iw, ih);
    const word = iw >= 56 && ih >= 40 && r() < 0.3;
    if (word) {
      const label = r.pick(LABELS);
      ctx.translate(w / 2, h / 2 + 1);
      ctx.rotate(r.range(-0.07, 0.07));
      ctx.font = `bold 15px ${SERIF}`;
      const tw = ctx.measureText(label).width;
      if (tw > iw - 10) ctx.font = `bold ${Math.floor((15 * (iw - 10)) / tw)}px ${SERIF}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = C.slate;
      ctx.fillText(label, 0, 0);
    } else {
      // The X brace: two boards, one over the other.
      for (const [x0, y0, x1, y1] of [[f, h - f, w - f, f], [f, f, w - f, h - f]]) {
        const len = Math.hypot(x1 - x0, y1 - y0);
        const nx = (-(y1 - y0) / len) * 5;
        const ny = ((x1 - x0) / len) * 5;
        ctx.beginPath();
        ctx.moveTo(x0 + nx, y0 + ny);
        ctx.lineTo(x1 + nx, y1 + ny);
        ctx.lineTo(x1 - nx, y1 - ny);
        ctx.lineTo(x0 - nx, y0 - ny);
        ctx.closePath();
        ctx.fillStyle = C.silver;
        ctx.fill();
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  ink(ctx, panel, LINE.detail);
  ink(ctx, box);
  // A nail in each corner.
  ctx.fillStyle = C.ink;
  for (const [nx, ny] of [[f / 2 + 1, f / 2 + 1], [w - f / 2 - 1, f / 2 + 1], [f / 2 + 1, h - f / 2 - 1], [w - f / 2 - 1, h - f / 2 - 1]]) {
    ctx.beginPath();
    ctx.arc(nx, ny, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The face of a breakable crate: loose paper slats with the dark inside
// showing between them, and one big crack from top to bottom. The context
// is clipped to the panel.
function paintSlats(ctx, r, f, iw, ih) {
  ctx.fillStyle = C.ink;
  ctx.fillRect(f, f, iw, ih);
  const n = ih >= 60 ? 3 : 2;
  const gap = 6;
  const sh = (ih - gap * (n - 1)) / n;
  ctx.fillStyle = C.paper;
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.translate(f + iw / 2, f + i * (sh + gap) + sh / 2);
    ctx.rotate((i % 2 ? 1 : -1) * r.range(0.02, 0.035));
    ctx.fillRect(-iw / 2 - 4, -sh / 2, iw + 8, sh);
    ctx.restore();
  }
  // The crack: an uneven zigzag, widest in the middle, with one spur.
  const cx = f + iw * r.range(0.42, 0.58);
  const steps = n * 2 - 1;
  const lean = r.range(-0.06, 0.06) * iw;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const end = i === 0 || i === steps;
    const u = end ? i / steps : (i + r.range(-0.22, 0.22)) / steps;
    const swing = end ? 0.02 : r.range(0.07, 0.13);
    pts.push([cx + lean * (u - 0.5) + (i % 2 ? 1 : -1) * iw * swing, f + ih * u, 1 + 2.8 * Math.sin(Math.PI * u)]);
  }
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  pts.forEach(([x, y, hw], i) => (i ? ctx.lineTo(x - hw, y) : ctx.moveTo(x - hw, y)));
  for (let i = steps; i >= 0; i--) ctx.lineTo(pts[i][0] + pts[i][2], pts[i][1]);
  ctx.closePath();
  ctx.fill();
  const [sx, sy] = pts[2];
  const dir = sx > cx ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + dir * iw * 0.13, sy - ih * 0.05);
  ctx.lineTo(sx + dir * iw * 0.2, sy + ih * 0.03);
  ctx.stroke();
}
