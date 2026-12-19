// Barrels float and bob on a sine wave. Solid on top. A whistle pops them.
import { PALETTE as C } from "../art/palette.js";
import { LINE, cached, shape, cel, shapeCel, ink } from "../art/ink.js";
import { CONFIG } from "../config.js";

export class Barrel {
  constructor(o) {
    this.type = "barrel";
    this.baseX = o.x;
    this.baseY = o.y ?? 540;
    this.x = o.x;
    this.y = this.baseY;
    this.w = o.w ?? 66;
    this.h = 90;
    this.bob = o.bob ?? 12;
    this.phase = o.phase ?? (o.x * 0.013) % (Math.PI * 2);
    this.freq = o.freq ?? 2.4;
    // The bob keeps time with the song: one cycle every periodBeats beats of
    // the music clock, from phaseBeats.
    this.periodBeats = o.periodBeats ?? CONFIG.moverBeats.barrel;
    this.phaseBeats = o.phaseBeats ?? 0;
    this.solid = "top";
    this.safe = false;
    this.popped = false;
    this.dx = 0;
    this.dy = 0;
  }

  update(dt, g) {
    if (this.popped) return;
    const ny = this.baseY + Math.sin((Math.PI * 2 * (g.beatCount + this.phaseBeats)) / this.periodBeats) * this.bob;
    this.dy = ny - this.y;
    this.y = ny;
  }

  pop(g) {
    if (this.popped) return;
    this.popped = true;
    this.solid = null;
    g.fx.splinters(this.x + this.w / 2, this.y + 20);
    g.fx.splash(this.x + this.w / 2, 0.6);
  }

  draw(ctx, g) {
    if (this.popped) return;
    const { x, y, w, h } = this;
    const tilt = Math.sin(g.time * this.freq + this.phase + 1) * 0.05;
    const spr = cached(`barrel:${w}:${this.baseX % 3}`, w + 24, h + 20, (c) => paintBarrel(c, w, h, this.baseX));
    ctx.save();
    ctx.translate(x + w / 2, y);
    ctx.rotate(tilt);
    ctx.drawImage(spr.canvas, -w / 2 - 12, -12, spr.w, spr.h);
    ctx.restore();
  }
}

// A fat keg: a bulging silver body with two staves hinted, two heavy iron
// hoops, one shine, and a paper lid (the part you land on) with a bung.
// Local coordinates: x = 0 down the middle, y = 0 at the collision top.
function paintBarrel(ctx, w, h, seed) {
  ctx.translate(w / 2 + 12, 12);
  const hw = w / 2;
  const bulge = 9;
  // The right-hand profile, top to bottom, as a cubic; the left mirrors it.
  const P = [[hw - 5, 4], [hw + bulge, h * 0.33], [hw + bulge, h * 0.67], [hw - 5, h - 3]];

  const body = new Path2D();
  body.moveTo(-P[0][0], P[0][1]);
  body.bezierCurveTo(-P[1][0], P[1][1], -P[2][0], P[2][1], -P[3][0], P[3][1]);
  body.quadraticCurveTo(-hw + 5, h, -hw + 10, h);
  body.lineTo(hw - 10, h);
  body.quadraticCurveTo(hw - 5, h, P[3][0], P[3][1]);
  body.bezierCurveTo(P[2][0], P[2][1], P[1][0], P[1][1], P[0][0], P[0][1]);
  body.closePath();
  cel(ctx, body, { fill: C.silver, shade: C.ash, depth: w * 0.2 });

  const hoops = [h * 0.2, h * 0.68];
  const band = 10;
  ctx.save();
  ctx.clip(body);
  ctx.lineCap = "round";
  // Two staves hinted, bowing with the body.
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  ctx.beginPath();
  for (const k of [-1, 1]) {
    const sx = k * hw * 0.34;
    ctx.moveTo(sx, 4);
    ctx.quadraticCurveTo(sx * 1.5, h / 2, sx, h);
  }
  ctx.stroke();
  // One shine, between the hoops on the lit side.
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-hw * 0.74, hoops[0] + band + 9);
  ctx.quadraticCurveTo(-hw * 0.84, h * 0.46, -hw * 0.76, hoops[1] - 7);
  ctx.stroke();
  // Iron hoops: flush with the staves, so the keg keeps one smooth outline.
  // They sag in the middle, the way a ring does seen from just above.
  ctx.fillStyle = C.ink;
  for (const hy of hoops) {
    const xe = hw + bulge + 6;
    ctx.beginPath();
    ctx.moveTo(-xe, hy - 1);
    ctx.quadraticCurveTo(0, hy + 9, xe, hy - 1);
    ctx.lineTo(xe, hy + band - 1);
    ctx.quadraticCurveTo(0, hy + band + 9, -xe, hy + band - 1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ink(ctx, body);

  // Lid and bung.
  shapeCel(ctx, shape.oval(0, 4, hw - 3, 8), { fill: C.paper, shade: C.silver, depth: 3.5 });
  const flip = Math.abs(Math.round(seed)) % 3 === 1 ? 1 : -1; // matches the sprite key
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.ellipse(flip * hw * 0.34, 4, 4, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
}
