// Base class for the Captain's zone vehicles (the river steamboat has its
// own class). Handles sliding in from the left with the Captain meter,
// smoke, toots and knock-backs; subclasses paint the vehicle.
// Also home of the two things every vehicle shares: the Captain's
// silhouette and the cartoon smoke.
import { PALETTE as C } from "../art/palette.js";
import { CONFIG } from "../config.js";
import { LINE, LIGHT, mix, darker } from "../art/ink.js";

const TAU = Math.PI * 2;

// Where the vehicle's front sits on screen for a Captain meter reading:
// from boatBowMin at 0 to boatBowMax at 100, and below 0, while the lead
// banks, dropping back to boatBowFloor (off screen) at the meter floor.
export function bowFor(meter) {
  if (meter >= 0) return CONFIG.boatBowMin + (CONFIG.boatBowMax - CONFIG.boatBowMin) * Math.min(1, meter / 100);
  return CONFIG.boatBowMin + (CONFIG.boatBowFloor - CONFIG.boatBowMin) * Math.min(1, meter / CONFIG.meterFloor);
}

export class Chaser {
  constructor() {
    this.wheel = 0;
    this.reset();
  }

  reset() {
    this.bow = CONFIG.boatBowMin;
    this.smoke = [];
    this.smokeT = 0;
    this.tootT = 0;
    this.extra = 0;
    this.knockT = 0;
  }

  toot() {
    this.tootT = 0.7;
  }

  knock() {
    this.knockT = 1;
  }

  // Points (relative to the bow, y relative to the ground line) that puff smoke.
  smokeOrigins() {
    return [];
  }

  update(dt, meter, time, beat) {
    const target = bowFor(meter) + this.extra - this.knockT * 260;
    this.knockT = Math.max(0, this.knockT - dt * 0.7);
    this.bow += (target - this.bow) * Math.min(1, dt * 3);
    this.wheel += dt * 9;
    this.tootT = Math.max(0, this.tootT - dt);
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.16;
      for (const [sx, sy] of this.smokeOrigins()) {
        this.smoke.push({ x: this.bow + sx, y: CONFIG.waterY + sy, r: 10 + beat * 6, life: 0, vx: -70 - Math.random() * 40, vy: -50 - Math.random() * 20 });
      }
    }
    for (const p of this.smoke) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += dt * 16;
    }
    this.smoke = this.smoke.filter((p) => p.life < 2 && p.y > -80);
  }

  draw(ctx, g) {
    drawSmoke(ctx, this.smoke, 2, this.smokeColor ? (p) => this.smokeColor(p) : undefined);
    ctx.save();
    ctx.translate(this.bow, CONFIG.waterY + Math.sin(g.time * 9) * 1.5);
    this.paint(ctx, g);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- smoke

// One sooty grey from the stack to the tail, so a plume reads as one shape.
const SOOT = mix(C.slate, C.ash, 0.5);
const smokeTone = () => SOOT;

// A puff pops out small, swells to its size, and shrinks away at the end of
// its life (it never fades).
const puffRadius = (p, maxLife) => p.r * Math.min(1, 0.5 + p.life * 2.5) * Math.min(1, (maxLife - p.life) / 0.4);

// Each puff is two round lobes.
const LOBE = [0.72, 0.18, 0.68]; // the small lobe: x and y offset and radius, as fractions of the big one

// Cartoon smoke. The whole plume is drawn as ONE shape: a single ink
// outline round all the puffs, flat fills, and one shadow crescent along
// its lower right. Draw it in screen space, before the vehicle.
//   puffs    [{ x, y, r, life }, ...], oldest first
//   maxLife  how long a puff lives, in seconds
//   toneOf   (puff) => colour of its lit side (default: one sooty grey);
//            its shadow side is the next darker tone. Keep to one colour
//            per plume, or two that never sit side by side.
//   line, outline   width and colour of the outline
export function drawSmoke(ctx, puffs, maxLife, toneOf = smokeTone, { line = LINE.prop, outline = C.ink } = {}) {
  if (!puffs.length) return;
  const lw = line;
  // The outline: every lobe, one line width bigger, in ink.
  ctx.fillStyle = outline;
  ctx.beginPath();
  for (const p of puffs) {
    const R = puffRadius(p, maxLife);
    if (R < 2) continue;
    ctx.moveTo(p.x + R + lw, p.y);
    ctx.arc(p.x, p.y, R + lw, 0, TAU);
    const r2 = R * LOBE[2];
    ctx.moveTo(p.x + R * LOBE[0] + r2 + lw, p.y + R * LOBE[1]);
    ctx.arc(p.x + R * LOBE[0], p.y + R * LOBE[1], r2 + lw, 0, TAU);
  }
  ctx.fill();
  // The shadow tone over every lobe, then the lit tone over all of each
  // lobe but a crescent on the side away from the light.
  for (let pass = 0; pass < 2; pass++) {
    for (const p of puffs) {
      const R = puffRadius(p, maxLife);
      if (R < 2) continue;
      const tone = toneOf(p);
      const d = pass ? Math.min(9, Math.max(2.5, R * 0.26)) / 2 : 0;
      const r2 = R * LOBE[2];
      const x = p.x + LIGHT.x * d;
      const y = p.y + LIGHT.y * d;
      ctx.fillStyle = pass ? tone : darker(tone);
      ctx.beginPath();
      ctx.arc(x, y, R - d, 0, TAU);
      ctx.moveTo(x + R * LOBE[0] + r2 - d, y + R * LOBE[1]);
      ctx.arc(x + R * LOBE[0], y + R * LOBE[1], Math.max(0.5, r2 - d), 0, TAU);
      ctx.fill();
    }
  }
}

// ---------------------------------------------------------------- the Captain

let capBody = null;
let capHead = null;
let capEye = null;

function buildCaptain() {
  // Shoulders: one hunched mound with a flat foot.
  capBody = new Path2D();
  capBody.moveTo(-41, 6);
  capBody.bezierCurveTo(-43, -10, -31, -20, -14, -19);
  capBody.lineTo(10, -17);
  capBody.bezierCurveTo(28, -16, 40, -8, 41, 6);
  capBody.closePath();
  // Head, heavy jaw and bulb nose.
  capHead = new Path2D();
  capHead.ellipse(2, -22, 17, 15.5, 0, 0, TAU);
  capHead.moveTo(24.5, -14.5);
  capHead.ellipse(14, -14.5, 10.5, 8.5, 0, 0, TAU);
  capHead.moveTo(27.5, -24);
  capHead.ellipse(21, -24, 6.5, 5.2, 0, 0, TAU);
  // Peaked cap: a tall crown and a brim jutting forward.
  capHead.moveTo(-16, -30);
  capHead.bezierCurveTo(-20, -42, -12, -49, 2, -48.5);
  capHead.bezierCurveTo(14, -48, 21, -44, 21.5, -35);
  capHead.closePath();
  capHead.moveTo(6, -36.5);
  capHead.lineTo(22, -37);
  capHead.quadraticCurveTo(33, -36, 37.5, -30);
  capHead.quadraticCurveTo(24, -31, 8, -28.5);
  capHead.closePath();
  // Pipe: stem and bowl.
  capHead.moveTo(21, -14);
  capHead.lineTo(33, -12.2);
  capHead.lineTo(33, -8.8);
  capHead.lineTo(21, -10.6);
  capHead.closePath();
  capHead.rect(31, -19.5, 8, 10.5);
  // One glaring eye: a slanted slit.
  capEye = new Path2D();
  capEye.moveTo(6.5, -29.5);
  capEye.lineTo(15.5, -26);
  capEye.quadraticCurveTo(11.5, -22.5, 7.5, -25.2);
  capEye.closePath();
}

// The Captain: only ever a dark silhouette. Broad hunched shoulders, a
// jowly head with a heavy jaw, a peaked cap, a pipe that puffs, and one
// glaring eye. Give him something light to stand against.
//   x, y   middle of his shoulders, at the sill he is seen over (the
//          silhouette is cut flat 6 px below it and stands about 50 px tall)
//   t      time in seconds: he sways once a second
//   s      scale
//   rim    optional colour of a thin rim round him (C.paper), for dark
//          backdrops
export function captain(ctx, x, y, t, s = 1, { rim = null } = {}) {
  if (!capBody) buildCaptain();
  const sway = Math.sin(t * TAU) * 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (rim) {
    ctx.strokeStyle = rim;
    ctx.lineWidth = 6;
    ctx.translate(sway * 0.4, 0);
    ctx.stroke(capBody);
    ctx.translate(sway * 0.6, 0);
    ctx.stroke(capHead);
    ctx.translate(-sway, 0);
  }
  // Pipe smoke: two small rings rising in turn.
  for (let i = 0; i < 2; i++) {
    const k = (((t + i * 0.5) % 1) + 1) % 1;
    const r = (2.4 + k * 3.4) * Math.min(1, (1 - k) / 0.25);
    ctx.beginPath();
    ctx.arc(35.5 + sway + Math.sin(k * 5 + i) * 1.5, -24 - k * 17, r, 0, TAU);
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.thin;
    ctx.stroke();
  }
  ctx.fillStyle = C.ink;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1.5; // rounds the corners of the silhouette
  ctx.translate(sway * 0.4, 0);
  ctx.fill(capBody);
  ctx.stroke(capBody);
  ctx.translate(sway * 0.6, 0);
  ctx.fill(capHead);
  ctx.stroke(capHead);
  ctx.fillStyle = C.paper;
  ctx.fill(capEye);
  // The band of his cap.
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = LINE.thin;
  ctx.beginPath();
  ctx.moveTo(-13.5, -33.5);
  ctx.quadraticCurveTo(4, -37, 18.5, -35);
  ctx.stroke();
  ctx.restore();
}
