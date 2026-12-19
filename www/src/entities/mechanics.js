// Mechanic objects introduced across the zones. Platforms share the
// platform interface (x, y top, w, h, solid, safe, dx, dy, update, draw,
// optional onLand). Themes can restyle any of them through theme.skins.
import { PALETTE as C } from "../art/palette.js";
import { TAU, rng, cached, wash, plank, rope, roughStroke } from "../art/ink.js";
import { puff } from "../art/draw.js";
import { CONFIG } from "../config.js";

function stroke(ctx, color, w) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

function skin(g, name) {
  return g.theme?.skins?.[name];
}

// A practice piece (soft: true) that was just touched puffs: a small cloud
// over its middle (x, y), about r across, that swells and fades as `left`
// (s of the puff remaining) runs out. The default for pieces with no skin.
export function drawPuff(ctx, x, y, r, left) {
  if (!(left > 0)) return;
  const u = Math.max(0, Math.min(1, left / CONFIG.puffTime)); // 1 at the touch, 0 when it is gone
  const k = r * (0.75 + (1 - u) * 0.6);
  ctx.save();
  ctx.globalAlpha = Math.min(1, u * 1.8);
  puff(
    ctx,
    [
      [x - k * 0.62, y + k * 0.12, k * 0.48],
      [x - k * 0.12, y - k * 0.3, k * 0.6],
      [x + k * 0.58, y + k * 0.05, k * 0.5],
      [x + k * 0.1, y + k * 0.38, k * 0.46],
    ],
    C.paper,
    2.4,
  );
  ctx.restore();
}

// A zone skin drawing a practice piece (soft: true): it is drawn at half
// strength, the same in every zone (the skin need not know about it).
function drawSkin(ctx, sk, o, g) {
  if (!o.soft) return sk(ctx, o, g);
  ctx.save();
  ctx.globalAlpha *= 0.5;
  sk(ctx, o, g);
  ctx.restore();
}

// ---------------------------------------------------------------- springboard

export class Spring {
  constructor(o) {
    this.type = "spring";
    this.x = o.x;
    this.base = o.y ?? 520;
    this.w = 64;
    this.h = 24;
    this.y = this.base - this.h;
    this.solid = "top";
    this.safe = false;
    this.dx = 0;
    this.dy = 0;
    this.squish = 0;
  }

  update(dt, g) {
    this.squish = Math.max(0, this.squish - dt * 5);
    // Running onto the springboard fires it too: a hero on the ground it
    // stands on (not one on a shelf above it, or on the floor under a shelf
    // it stands on), as for the spring catch (physics.js springAhead).
    const h = g.hero;
    if (h.ground && h.ground !== this && h.state === "run" && Math.abs(h.y - this.base) <= 2 && h.x > this.x + 8 && h.x < this.x + this.w - 8 && this.squish < 0.2) {
      this.onLand(h, g);
    }
  }

  onLand(h, g) {
    this.squish = 1;
    g.bounce(CONFIG.springVelocity, this.x + this.w / 2, this.y, "BOING!");
  }

  draw(ctx, g) {
    const sk = skin(g, "spring");
    if (sk) return sk(ctx, this, g);
    const { x, base } = this;
    const top = this.y + this.squish * 12;
    ctx.save();
    // Base plate.
    ctx.fillStyle = C.charcoal;
    ctx.fillRect(x + 4, base - 6, this.w - 8, 6);
    stroke(ctx, C.ink, 2);
    ctx.strokeRect(x + 4, base - 6, this.w - 8, 6);
    // Coil.
    stroke(ctx, C.ink, 3.5);
    ctx.beginPath();
    const n = 5;
    for (let i = 0; i <= n; i++) {
      const yy = base - 6 - ((base - 6 - (top + 8)) * i) / n;
      ctx.lineTo(x + this.w / 2 + (i % 2 ? 14 : -14), yy);
    }
    ctx.stroke();
    stroke(ctx, C.silver, 1.4);
    ctx.stroke();
    // Paddle.
    plank(ctx, x, top, this.w, 9, rng(7), { fill: C.paper, line: 2.2, nails: false });
    ctx.restore();
  }
}

// ---------------------------------------------------------------- crumbling ledge

export class Crumble {
  constructor(o) {
    this.type = "crumble";
    this.x = o.x;
    this.baseY = o.y ?? 520;
    this.y = this.baseY;
    this.w = o.w ?? 180;
    this.h = 30;
    this.solid = "top";
    this.safe = false;
    this.dx = 0;
    this.dy = 0;
    this.reset();
  }

  reset() {
    this.t = -1; // -1 = untouched
    this.fallV = 0;
    this.y = this.baseY;
    this.solid = "top";
    this.rot = 0;
  }

  onLand(h, g) {
    if (this.t < 0) {
      this.t = 0;
      g.hooks.sfx("creak");
    }
  }

  update(dt, g) {
    const prev = this.y;
    if (this.t >= 0) {
      this.t += dt;
      if (this.t > CONFIG.crumbleDelay) {
        if (this.solid) g.fx.debris(this.x + this.w / 2, this.y);
        this.solid = null;
        this.fallV += 1800 * dt;
        this.y += this.fallV * dt;
        this.rot += dt * 0.8;
      }
    }
    this.dy = this.y - prev;
  }

  draw(ctx, g) {
    if (this.y > 900) return;
    const shake = this.t >= 0 && this.solid ? Math.sin(this.t * 80) * 2 : 0;
    ctx.save();
    ctx.translate(this.x + this.w / 2 + shake, this.y);
    ctx.rotate(this.rot);
    const sk = skin(g, "crumble");
    if (sk) sk(ctx, this, g);
    else {
      const spr = cached(`crumble:${this.w}`, this.w + 8, this.h + 40, (c) => paintCrumble(c, this.w, this.h));
      ctx.drawImage(spr.canvas, -this.w / 2 - 4, -4, spr.w, spr.h);
    }
    ctx.restore();
  }
}

function paintCrumble(ctx, w, h) {
  const r = rng(w * 3);
  ctx.translate(4, 4);
  // Rotten boards with a big crack and dangling splinters.
  let x = 0;
  while (x < w - 1) {
    const bw = Math.min(w - x, r.range(40, 70));
    plank(ctx, x, 0, bw, 14, r, { fill: C.ash, line: 1.6 });
    x += bw;
  }
  plank(ctx, 6, 14, w - 12, 10, r, { fill: C.slate, nails: false, line: 1.6 });
  stroke(ctx, C.ink, 2);
  ctx.beginPath();
  ctx.moveTo(w * 0.45, 0);
  ctx.lineTo(w * 0.5, 8);
  ctx.lineTo(w * 0.42, 14);
  ctx.lineTo(w * 0.52, 24);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const sx = r.range(10, w - 10);
    ctx.beginPath();
    ctx.moveTo(sx, 24);
    ctx.lineTo(sx + r.range(-4, 4), 24 + r.range(6, 14));
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- beat platform

// A floor on the beat clock: solid while (beatCount + offset) % period < on,
// in beats of the music clock (fractions allowed). The builder gives every
// one in a chunk the same clock (b.beatClock): period the bar (4 beats, 3
// in a waltz), on = period - CONFIG.beatGap, and an offset that centres the
// gap on the middle of a tap hop taken on the bar's last beat. It trembles
// (tremble 0..1) through the CONFIG.beatTremble beats before it goes.
export class BeatPlatform {
  constructor(o) {
    this.type = "beat";
    this.x = o.x;
    this.y = o.y ?? 520;
    this.w = o.w ?? 170;
    this.h = 22;
    this.period = o.period ?? 4;
    this.on = o.on ?? this.period - CONFIG.beatGap;
    this.offset = o.offset ?? 0;
    this.solid = "top";
    this.safe = false;
    this.dx = 0;
    this.dy = 0;
    this.vis = 1;
    this.warn = 0;
    this.tremble = 0;
  }

  update(dt, g) {
    const ph = ((((g.beatCount ?? 0) + this.offset) % this.period) + this.period) % this.period;
    const lit = ph < this.on;
    const T = CONFIG.beatTremble;
    this.warn = lit && ph > this.on - T ? (ph - this.on + T) / T : 0;
    this.tremble = this.warn; // 0..1 through the beatTremble beats before it blinks out
    this.solid = lit ? "top" : null;
    this.vis += ((lit ? 1 : 0) - this.vis) * Math.min(1, dt * 18);
  }

  draw(ctx, g) {
    const sk = skin(g, "beat");
    if (this.warn) {
      ctx.save();
      ctx.translate(Math.sin(g.time * 70) * 3 * this.warn, 0);
    }
    if (sk) sk(ctx, this, g);
    else this.paint(ctx);
    if (this.warn) ctx.restore();
  }

  paint(ctx) {
    const { x, y, w } = this;
    // Ghost outline always shows where it will be.
    ctx.save();
    stroke(ctx, C.ink, 2);
    ctx.setLineDash([8, 7]);
    ctx.strokeRect(x, y, w, 18);
    ctx.setLineDash([]);
    if (this.vis > 0.02) {
      ctx.globalAlpha = this.vis;
      const spr = cached(`beat:${w}`, w + 16, 40, (c) => paintStroke(c, w));
      const s = 0.85 + this.vis * 0.15;
      ctx.translate(x + w / 2, y + 9);
      ctx.scale(s, s);
      ctx.drawImage(spr.canvas, -w / 2 - 8, -17, spr.w, spr.h);
    }
    ctx.restore();
  }
}

function paintStroke(ctx, w) {
  // A fat, dry-brush paint stroke with bristle streaks.
  const r = rng(w);
  ctx.translate(8, 6);
  const p = new Path2D();
  p.moveTo(0, 6);
  p.bezierCurveTo(w * 0.3, -2, w * 0.7, 2, w, 4);
  p.lineTo(w - 4, 22);
  p.bezierCurveTo(w * 0.6, 26, w * 0.3, 20, 4, 24);
  p.closePath();
  ctx.fillStyle = C.charcoal;
  ctx.fill(p);
  ctx.save();
  ctx.clip(p);
  stroke(ctx, C.slate, 1.2);
  for (let i = 0; i < 9; i++) {
    const yy = 4 + i * 2.4;
    ctx.beginPath();
    ctx.moveTo(r.range(0, 20), yy);
    ctx.lineTo(w - r.range(0, 30), yy + r.range(-1, 1));
    ctx.stroke();
  }
  ctx.fillStyle = C.paper;
  ctx.globalAlpha = 0.5;
  ctx.fillRect(6, 6, w - 20, 2.5);
  ctx.restore();
  roughStroke(ctx, p, 2.4);
}

// ---------------------------------------------------------------- lift (vertical mover)

export class Lift {
  constructor(o) {
    this.type = "lift";
    this.x = o.x;
    this.baseY = o.y ?? 480;
    this.y = this.baseY;
    this.w = o.w ?? 150;
    this.h = 22;
    this.range = o.range ?? 90; // px up and down
    // One trip down and up every periodBeats beats of the song, from phaseBeats.
    this.periodBeats = o.periodBeats ?? CONFIG.moverBeats.lift;
    this.phaseBeats = o.phaseBeats ?? 0;
    this.solid = "top";
    this.safe = false;
    this.dx = 0;
    this.dy = 0;
  }

  update(dt, g) {
    const ny = this.baseY + Math.sin((TAU * (g.beatCount + this.phaseBeats)) / this.periodBeats) * this.range;
    this.dy = ny - this.y;
    this.y = ny;
  }

  draw(ctx, g) {
    const sk = skin(g, "lift");
    if (sk) return sk(ctx, this, g);
    const { x, y, w } = this;
    // Chains up out of frame.
    stroke(ctx, C.ink, 2);
    for (const cx of [x + 14, x + w - 14]) {
      ctx.beginPath();
      for (let yy = y; yy > -20; yy -= 10) {
        ctx.moveTo(cx - 3, yy);
        ctx.ellipse(cx, yy - 5, 3, 5, 0, 0, TAU);
      }
      ctx.stroke();
    }
    const spr = cached(`lift:${w}`, w + 8, 34, (c) => {
      const r = rng(w);
      c.translate(4, 4);
      plank(c, 0, 0, w, 12, r, { fill: C.silver, line: 2 });
      plank(c, 6, 12, w - 12, 10, r, { fill: C.ash, line: 1.8, nails: false });
    });
    ctx.drawImage(spr.canvas, x - 4, y - 4, spr.w, spr.h);
  }
}

// ---------------------------------------------------------------- balloon bouncer

export class Balloon {
  constructor(o) {
    this.type = "balloon";
    // The body is 56 px wide at o.x; its feet-catching box is a little wider
    // (his shoes reach past his body box). Drawn from the middle.
    this.x = o.x - CONFIG.balloonGrace;
    this.baseY = o.y ?? 420;
    this.y = this.baseY;
    this.w = 56 + 2 * CONFIG.balloonGrace;
    this.h = 60;
    this.solid = "top";
    this.safe = false;
    this.dx = 0;
    this.dy = 0;
    this.popT = 0;
    this.seed = o.x;
    // It bobs CONFIG.balloonBob px on the music clock, once every periodBeats beats.
    this.periodBeats = o.periodBeats ?? CONFIG.moverBeats.balloon;
    this.phaseBeats = o.phaseBeats ?? 0;
  }

  reset() {
    this.popT = 0;
    this.solid = "top";
  }

  onLand(h, g) {
    g.bounce(CONFIG.balloonVelocity, this.x + this.w / 2, this.y, "POP!");
    g.fx.splinters(this.x + this.w / 2, this.y + 20, true);
    this.popT = 3;
    this.solid = null;
  }

  update(dt, g) {
    const prev = this.y;
    this.y = this.baseY + Math.sin((TAU * (g.beatCount + this.phaseBeats)) / this.periodBeats) * CONFIG.balloonBob;
    this.dy = this.y - prev;
    if (this.popT > 0) {
      this.popT -= dt;
      if (this.popT <= 0) this.solid = "top";
    }
  }

  draw(ctx, g) {
    if (this.popT > 0) return;
    const sk = skin(g, "balloon");
    if (sk) return sk(ctx, this, g);
    const cx = this.x + this.w / 2;
    const cy = this.y + 30;
    stroke(ctx, C.ink, 1.6);
    ctx.beginPath();
    ctx.moveTo(cx, cy + 32);
    ctx.bezierCurveTo(cx - 8, cy + 50, cx + 8, cy + 66, cx, cy + 86);
    ctx.stroke();
    const b = new Path2D();
    b.ellipse(cx, cy, 28, 32, 0, 0, TAU);
    wash(ctx, b, this.seed % 2 ? C.paper : C.silver, C.slate, { dir: "right", strength: 0.6, x: cx - 28, y: cy - 32, w: 56, h: 64 });
    roughStroke(ctx, b, 3);
    ctx.fillStyle = C.paper;
    ctx.beginPath();
    ctx.ellipse(cx - 10, cy - 14, 5, 9, -0.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 36);
    ctx.lineTo(cx + 5, cy + 36);
    ctx.lineTo(cx, cy + 30);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------------------------------------------------------------- swing hook

export class Hook {
  constructor(o) {
    this.type = "hook";
    this.x = o.x;
    this.y = o.y ?? 300;
    this.grabbed = 0;
    this.sway = 0;
    this.glint = false; // the grab cue: on while the hero is up to hookGlint px before it (not swinging)
  }

  update(dt, g) {
    this.grabbed = Math.max(0, this.grabbed - dt * 2);
    const h = g?.hero;
    this.glint = !!h && !h.swing && h.x < this.x && this.x - h.x < CONFIG.hookGlint;
  }

  draw(ctx, g) {
    const sk = skin(g, "hook");
    if (sk) return sk(ctx, this, g);
    const { x, y } = this;
    const sw = Math.sin(g.time * 1.5 + x) * 3;
    rope(ctx, [[x + sw * 0.2, -10], [x + sw * 0.6, y * 0.5], [x + sw, y - 12]], 5);
    const ring = new Path2D();
    ring.arc(x + sw, y, 13, 0, TAU);
    ring.arc(x + sw, y, 7, 0, TAU, true);
    wash(ctx, ring, C.ash, C.ink, { dir: "right", strength: 0.6, x: x - 13, y: y - 13, w: 26, h: 26 });
    roughStroke(ctx, ring, 2.4);
    if (this.glint) {
      // A gentle glint so players notice it.
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(g.time * 6);
      stroke(ctx, C.paper, 2);
      ctx.beginPath();
      ctx.arc(x + sw, y, 18, -2.4, -1.2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

// ---------------------------------------------------------------- instrument power-up

export const POWER_NAMES = { trombone: "SLIDE TROMBONE", drum: "BASS DRUM", tuba: "TUBA", washboard: "WASHBOARD" };
// The card a power-up shows when it is taken: { text (touch), desktop }.
export const POWER_TIPS = {
  trombone: { text: "HOLD TO GLIDE", desktop: "HOLD SPACE TO GLIDE" },
  drum: { text: "SWIPE UP TO BOOM", desktop: "PRESS W TO BOOM" },
  tuba: { text: "A BUBBLE SAVES ONE SPILL", desktop: "A BUBBLE SAVES ONE SPILL" },
  washboard: { text: "DASH! NOTHING CAN STOP YOU", desktop: "DASH! NOTHING CAN STOP YOU" },
};

export class Power {
  constructor(o) {
    this.type = "power";
    this.kind = o.kind;
    this.x = o.x;
    this.y = o.y ?? 430;
    this.taken = false;
  }

  draw(ctx, g) {
    if (this.taken) return;
    const bob = Math.sin(g.time * 3 + this.x) * 5;
    const s = 1 + g.beat * 0.1;
    ctx.save();
    ctx.translate(this.x, this.y + bob);
    ctx.scale(s, s);
    // Badge.
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, TAU);
    ctx.fillStyle = C.paper;
    ctx.fill();
    stroke(ctx, C.ink, 3);
    ctx.stroke();
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, TAU);
    stroke(ctx, C.ash, 1.5);
    ctx.stroke();
    ctx.setLineDash([]);
    instrument(ctx, this.kind, 0, 0, 1);
    // Sparkle rays.
    stroke(ctx, C.ink, 2);
    for (let i = 0; i < 4; i++) {
      const a = g.time * 2 + (i * TAU) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 36, Math.sin(a) * 36);
      ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// Small instrument glyphs, centred on (x, y) at scale s (about 40 px wide).
export function instrument(ctx, kind, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  stroke(ctx, C.ink, 2.4);
  ctx.fillStyle = C.ink;
  if (kind === "trombone") {
    ctx.beginPath();
    ctx.moveTo(-18, -6);
    ctx.lineTo(10, -6);
    ctx.moveTo(-18, 2);
    ctx.lineTo(14, 2);
    ctx.moveTo(-18, -6);
    ctx.quadraticCurveTo(-24, -2, -18, 2);
    ctx.moveTo(10, -6);
    ctx.lineTo(10, 8);
    ctx.lineTo(-6, 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(14, 2);
    ctx.lineTo(22, -6);
    ctx.lineTo(22, 10);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "drum") {
    ctx.beginPath();
    ctx.ellipse(0, -8, 16, 5, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-16, -8);
    ctx.lineTo(-16, 10);
    ctx.moveTo(16, -8);
    ctx.lineTo(16, 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 10, 16, 5, 0, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      ctx.moveTo(-16 + k * 10, -4);
      ctx.lineTo(-10 + k * 10, 12);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(6, -14);
    ctx.lineTo(18, -22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(19, -23, 3, 0, TAU);
    ctx.fill();
  } else if (kind === "tuba") {
    ctx.beginPath();
    ctx.arc(-2, 4, 11, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(4, -6);
    ctx.lineTo(10, -14);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(4, -18);
    ctx.lineTo(18, -18);
    ctx.lineTo(16, -10);
    ctx.lineTo(6, -10);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-6, -2, 3, 9);
    ctx.fillRect(-1, -2, 3, 9);
  } else if (kind === "washboard") {
    ctx.strokeRect(-12, -16, 24, 32);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      ctx.moveTo(-9, -10 + k * 4.5);
      ctx.quadraticCurveTo(0, -13 + k * 4.5, 9, -10 + k * 4.5);
    }
    ctx.stroke();
    ctx.fillRect(-14, -20, 28, 5);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- film reel collectible

export class Reel {
  constructor(o) {
    this.type = "reel";
    this.x = o.x;
    this.y = o.y ?? 300;
    this.taken = false;
  }

  draw(ctx, g) {
    if (this.taken) return;
    filmReel(ctx, this.x, this.y + Math.sin(g.time * 2.5) * 4, 22, g.time * 2);
  }
}

export function filmReel(ctx, x, y, r, spin = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  const disc = new Path2D();
  disc.arc(0, 0, r, 0, TAU);
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5;
    disc.moveTo(Math.cos(a) * r * 0.55 + r * 0.2, Math.sin(a) * r * 0.55);
    disc.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.2, 0, TAU, true);
  }
  ctx.fillStyle = C.ink;
  ctx.fill(disc, "evenodd");
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.14, 0, TAU);
  ctx.fillStyle = C.paper;
  ctx.fill();
  stroke(ctx, C.paper, 1.5);
  ctx.beginPath();
  ctx.arc(0, 0, r + 2, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- boss-chase switch

// A lever (base at y). A raised lever (base leverRaised px or more above the
// floor under it, see level.js) answers a whistle only from a grounded hero
// whose feet are within leverReach of its base. `lit`: a whistle now would
// pull it (its WHISTLE! label shows from that).
export class Switch {
  constructor(o) {
    this.type = "switch";
    this.x = o.x;
    this.y = o.y ?? 520;
    this.flipped = 0;
    this.used = false;
    this.raised = false;
    this.lit = false;
  }

  update(dt, g) {
    if (this.used) this.flipped = Math.min(1, this.flipped + dt * 6);
    this.lit = !this.used && !!g?.leverLit?.(this);
  }

  draw(ctx, g) {
    const sk = skin(g, "switch");
    if (sk) return sk(ctx, this, g);
    const { x, y } = this;
    // Lever box.
    const box = new Path2D();
    box.rect(x - 22, y - 34, 44, 34);
    wash(ctx, box, C.ash, C.ink, { dir: "right", strength: 0.5, x: x - 22, y: y - 34, w: 44, h: 34 });
    roughStroke(ctx, box, 2.5);
    const a = -0.7 + this.flipped * 1.4;
    stroke(ctx, C.ink, 5);
    ctx.beginPath();
    ctx.moveTo(x, y - 30);
    ctx.lineTo(x + Math.sin(a) * 40, y - 30 - Math.cos(a) * 40);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + Math.sin(a) * 40, y - 30 - Math.cos(a) * 40, 7, 0, TAU);
    ctx.fillStyle = C.paper;
    ctx.fill();
    stroke(ctx, C.ink, 2.5);
    ctx.stroke();
    if (this.lit) {
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(g.time * 8);
      ctx.font = 'bold 15px Georgia, "Times New Roman", serif';
      ctx.textAlign = "center";
      ctx.fillStyle = C.ink;
      ctx.fillText("WHISTLE!", x, y - 90);
      ctx.globalAlpha = 1;
    }
  }
}

// ---------------------------------------------------------------- ghost

// floorY: the top of the floor under it (for its shadow) and heightClass
// "low", "high" or "ceiling" (its height over that floor) are set by
// level.js. soft: a practice ghost (a touch only puffs it).
export class Ghost {
  constructor(o) {
    this.type = "ghost";
    this.x0 = o.x;
    this.x = o.x;
    this.y0 = o.y ?? 440;
    this.cy = this.y0;
    this.r = 24;
    this.stun = 0;
    this.squish = 0;
    // It bobs CONFIG.ghostBob px on the music clock, once every periodBeats
    // beats, and drifts sideways only if a piece gives it a range (px).
    this.periodBeats = o.periodBeats ?? CONFIG.moverBeats.ghost;
    this.phaseBeats = o.phaseBeats ?? 0;
    this.range = o.range ?? 0;
    this.soft = !!o.soft;
    this.puff = 0; // s left of the puff after a practice touch (0 when not)
    this.touching = false;
    this.dodge = 0; // 1: it crossed his upright box while he slid or flew; -1: no DODGE from it (any more)
    this.floorY = CONFIG.waterY;
    this.heightClass = "high";
  }

  whistled() {
    this.stun = 2.5;
  }

  // Back to how it started (the hero respawned behind it).
  reset() {
    this.stun = 0;
    this.squish = 0;
    this.puff = 0;
    this.touching = false;
    this.dodge = 0;
  }

  update(dt, g) {
    this.stun = Math.max(0, this.stun - dt);
    this.puff = Math.max(0, this.puff - dt);
    const k = (TAU * (g.beatCount + this.phaseBeats)) / this.periodBeats;
    this.x = this.range ? this.x0 + Math.sin(k / 2) * this.range : this.x0;
    this.cy = this.y0 + Math.sin(k) * CONFIG.ghostBob;
  }

  draw(ctx, g) {
    const { x, cy } = this;
    // A practice ghost just touched goes up in a puff, in every zone; one
    // not yet touched is pale (drawSkin, or the default below).
    if (this.puff > 0) {
      drawPuff(ctx, x, cy, 46, this.puff);
      return;
    }
    const sk = skin(g, "ghost");
    if (sk) return drawSkin(ctx, sk, this, g);
    ctx.save();
    ctx.globalAlpha = this.stun > 0 ? 0.25 : this.soft ? 0.5 : 0.95; // a practice ghost is pale
    ctx.translate(x, cy);
    const t = g.time;
    const p = new Path2D();
    p.moveTo(-22, 22);
    p.bezierCurveTo(-26, -10, -16, -32, 0, -32);
    p.bezierCurveTo(16, -32, 26, -10, 22, 22);
    for (let i = 0; i <= 4; i++) {
      const xx = 22 - i * 11;
      p.quadraticCurveTo(xx - 5.5, 30 + Math.sin(t * 8 + i) * 4, xx - 11, 22);
    }
    p.closePath();
    wash(ctx, p, C.paper, C.ash, { dir: "right", strength: 0.7, x: -26, y: -32, w: 52, h: 62 });
    roughStroke(ctx, p, 2.6);
    ctx.fillStyle = C.ink;
    if (this.stun > 0) {
      stroke(ctx, C.ink, 2);
      ctx.beginPath();
      ctx.arc(-8, -10, 4, 0.2, Math.PI - 0.2);
      ctx.arc(8, -10, 4, 0.2, Math.PI - 0.2);
      ctx.stroke();
    } else {
      for (const ex of [-8, 8]) {
        ctx.beginPath();
        ctx.ellipse(ex, -12, 4.5, 7, 0, 0, TAU);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.ellipse(0, 6, 7, 6 + Math.sin(t * 5) * 2, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- shelf

// A one-way plank in the air: land on it from above, pass through it from
// below and from the sides. A respawn point when it is long enough for the
// whole respawn run-in (respawnRoom, see loadLevel), as a dock is.
// x: left edge, y: top surface, h: 18.
export class Shelf {
  constructor(o) {
    this.type = "shelf";
    this.x = o.x;
    this.y = o.y;
    this.w = o.w ?? 200;
    this.h = o.h ?? 18;
    this.solid = "top";
    this.safe = true;
    this.dx = 0;
    this.dy = 0;
  }

  update() {}

  draw(ctx, g) {
    const sk = skin(g, "shelf");
    if (sk) return sk(ctx, this, g);
    // A plank on two brackets.
    const { x, y, w, h } = this;
    const spr = cached(`shelf:${w}:${h}`, w + 8, h + 44, (c) => paintShelf(c, w, h));
    ctx.drawImage(spr.canvas, x - 4, y - 4, spr.w, spr.h);
  }
}

function paintShelf(ctx, w, h) {
  const r = rng(w * 5 + h);
  ctx.translate(4, 4);
  const inset = Math.min(30, w * 0.18);
  for (const [bx, dir] of [[inset, 1], [w - inset, -1]]) {
    const p = new Path2D();
    p.moveTo(bx - dir * 3, h - 2);
    p.lineTo(bx + dir * 26, h - 2);
    p.lineTo(bx + dir * 3, h + 34);
    p.lineTo(bx - dir * 3, h + 34);
    p.closePath();
    ctx.fillStyle = C.charcoal;
    ctx.fill(p);
    roughStroke(ctx, p, 2.2);
  }
  plank(ctx, 0, 0, w, h, r, { fill: C.silver, line: 2.2 });
}

// ---------------------------------------------------------------- bar

// A low hanging bar: everything from above the screen down to its bottom
// edge y is in the way, so it can only be slid under. Touching it standing
// or in the air is a bonk (game.js). x: left edge, w: 50-140 px. soft: a
// practice bar (a touch only puffs it). top: null, or the underside of a
// shelf (or other solid) right over the whole bar that it hangs from
// (level.js finds it): then it fills only top..y, and a hero on that shelf
// runs over it. Skins draw it from top when top is a number.
export class Bar {
  constructor(o) {
    this.type = "bar";
    this.x = o.x;
    this.w = o.w ?? 90;
    this.y = o.y ?? 520 - CONFIG.barClearance; // level.js puts it barClearance over the floor under it
    this.top = o.top ?? null;
    this.soft = !!o.soft;
    this.puff = 0; // s left of the puff after a practice touch (0 when not)
    this.touching = false;
  }

  update(dt) {
    this.puff = Math.max(0, this.puff - dt);
  }

  reset() {
    this.puff = 0;
    this.touching = false;
  }

  draw(ctx, g) {
    const { x, y, w } = this;
    const sk = skin(g, "bar");
    if (sk) {
      // A practice bar is pale and puffs when touched, in every zone.
      drawSkin(ctx, sk, this, g);
      drawPuff(ctx, x + w / 2, y - 22, Math.max(40, w * 0.5), this.puff);
      return;
    }
    // A heavy beam on two chains (up to whatever it hangs from), its bottom
    // edge striped ink and paper so it reads as "duck!".
    const hang = this.top ?? -20;
    const bh = Math.min(44, Math.max(14, y - hang));
    const top = y - bh;
    stroke(ctx, C.ink, 2.2);
    for (const cx of [x + 14, x + w - 14]) {
      ctx.beginPath();
      for (let yy = top; yy > hang; yy -= 10) {
        ctx.moveTo(cx + 3, yy - 5);
        ctx.ellipse(cx, yy - 5, 3, 5, 0, 0, TAU);
      }
      ctx.stroke();
    }
    const beam = new Path2D();
    beam.rect(x, top, w, bh);
    wash(ctx, beam, this.soft ? C.silver : C.slate, C.charcoal, { dir: "down", strength: 0.5, x, y: top, w, h: bh });
    ctx.save();
    ctx.clip(beam);
    ctx.fillStyle = C.paper;
    ctx.fillRect(x, y - 14, w, 14);
    ctx.fillStyle = C.ink;
    for (let sx = x - 14; sx < x + w; sx += 20) {
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx + 10, y);
      ctx.lineTo(sx + 24, y - 14);
      ctx.lineTo(sx + 14, y - 14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    roughStroke(ctx, beam, 3);
    stroke(ctx, C.ink, 2);
    ctx.beginPath();
    ctx.moveTo(x, y - 14);
    ctx.lineTo(x + w, y - 14);
    ctx.stroke();
    drawPuff(ctx, x + w / 2, y - 22, Math.max(40, w * 0.5), this.puff);
  }
}

// ---------------------------------------------------------------- shallows

// Shallow water: y is the water line; a sand bar lies `depth` under it
// (CONFIG.shallowsDepth, 30 px; a Sand platform, made with it by level.js),
// so a miss wades instead of falling in, and a tap climbs out onto the
// ledge (a jump off the firm sand kicks harder, see Sand). Floats over it
// stay top-solid: he wades past under them. Skins draw the sand's top at
// y + depth, where he stands.
export class Shallows {
  constructor(o) {
    this.type = "shallows";
    this.x = o.x;
    this.w = o.w;
    this.y = o.y ?? CONFIG.waterY;
    this.depth = CONFIG.shallowsDepth;
  }

  draw(ctx, g) {
    const sk = skin(g, "shallows");
    if (sk) return sk(ctx, this, g);
    // Wet sand under clear water: a low mound of sand, the water line ruled
    // across it.
    const { x, w, y } = this;
    const sand = y + this.depth;
    const p = new Path2D();
    p.moveTo(x - 10, CONFIG.height + 10);
    p.lineTo(x - 10, sand + 14);
    p.quadraticCurveTo(x + 10, sand, x + 40, sand);
    p.lineTo(x + w - 40, sand);
    p.quadraticCurveTo(x + w - 10, sand, x + w + 10, sand + 14);
    p.lineTo(x + w + 10, CONFIG.height + 10);
    p.closePath();
    wash(ctx, p, C.silver, C.ash, { dir: "down", strength: 0.6, x, y: sand, w, h: CONFIG.height - sand });
    roughStroke(ctx, p, 2.4);
    stroke(ctx, C.paper, 2);
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x + w, y + 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// The sand bar under shallows: an unseen top-solid floor (its Shallows
// draws it). Landing on it wades: a splash puff, no fall. A jump off it
// leaves at jumpVelocity (CONFIG.sandJumpVelocity), so a tap climbs the
// 110 px back up onto a dock; pinned against one, he climbs out by himself
// (game.js climbOut).
export class Sand {
  constructor(o) {
    this.type = "sand";
    this.x = o.x;
    this.w = o.w;
    this.y = (o.y ?? CONFIG.waterY) + CONFIG.shallowsDepth;
    this.h = 20;
    this.solid = "top";
    this.safe = false;
    this.dx = 0;
    this.dy = 0;
    this.jumpVelocity = CONFIG.sandJumpVelocity;
  }

  update() {}

  onLand(h, g) {
    g.fx.splash(h.x, 0.5);
    g.hooks.sfx("splash");
  }

  draw() {}
}
