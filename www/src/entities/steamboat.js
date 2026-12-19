// The Captain's sidewheel steamboat, chasing from the left edge.
// Drawn in screen space; it slides further on as the Captain meter rises.
// The Captain appears only as a dark silhouette in the wheelhouse.
//
// The boat is built like a wedding cake at the bow, so that even the little
// of it that shows at a low meter reads as "the Captain's steamboat": the
// prow, the tall white tiers, and on top the wheelhouse with the Captain
// glaring out of it. As the meter rises the two black stacks slide on, then
// the big paddle box.
import { PALETTE as C } from "../art/palette.js";
import { TAU, puff } from "../art/draw.js";
import { LINE, cached, shape, cel, shapeCel, ink, rimShade, alpha } from "../art/ink.js";
import { CONFIG } from "../config.js";
import { captain, drawSmoke } from "./chaser.js";

// Boat-local coordinates: x = 0 at the bow, y = 0 at the waterline.
const BODY_X = 920;
const BODY_Y = 440;
const BODY_W = 960;
const BODY_H = 480;
const DECK = -62; // the main deck
const CABIN = { x0: -700, x1: -40, top: -150 }; // main cabin, on the deck
const BOILER = { x0: -720, x1: -24, top: -164 }; // the deck over it (14 thick)
const TEXAS = { x0: -610, x1: -50, top: -213 }; // upper cabin
const ROOF = { x0: -624, x1: -38, top: -226 }; // its roof (13 thick)
const HX = -178; // wheelhouse left edge
const HOUSE = { w: 120, top: -312 }; // the wheelhouse stands on the roof
const WIN = { x: HX + 10, y: -302, w: 100, h: 58 }; // the Captain's window
const STACKS = [-240, -195]; // where update() makes the smoke
const STK = { x: -266, y: -432, w: 98, h: 240, px: -217.5, py: ROOF.top + 13 }; // stack sprite box and its pivot
const FLAG = { x: HX + 60, top: -392, h: 22, len: 38 }; // the pennant, on a staff on the wheelhouse dome
const PROW_TOP = -70; // top of the prow's outline: the ledges the hero runs on are 80 px above the water
const WX = -450; // paddlewheel hub
const WY = -30;
const R = 92;

export class Steamboat {
  constructor() {
    this.bow = CONFIG.boatBowMin;
    this.wheel = 0;
    this.smoke = [];
    this.smokeT = 0;
    this.tootT = 0;
    this.extra = 0; // extra slide used for the caught animation
    this.knockT = 0;
  }

  reset() {
    this.bow = CONFIG.boatBowMin;
    this.smoke = [];
    this.tootT = 0;
    this.extra = 0;
    this.knockT = 0;
  }

  // Hit by cargo from a boss-chase switch: falls back for a moment.
  knock() {
    this.knockT = 1;
  }

  toot() {
    this.tootT = 0.7;
  }

  update(dt, meter, time, beat) {
    const target =
      CONFIG.boatBowMin + (CONFIG.boatBowMax - CONFIG.boatBowMin) * Math.min(1, meter / 100) + this.extra - this.knockT * 260;
    this.knockT = Math.max(0, this.knockT - dt * 0.7);
    this.bow += (target - this.bow) * Math.min(1, dt * 3);
    this.wheel += dt * 3.2;
    this.tootT = Math.max(0, this.tootT - dt);

    // Smoke from the two stacks.
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.16;
      for (const sx of [-240, -195]) {
        this.smoke.push({ x: this.bow + sx, y: CONFIG.waterY - 410, r: 12 + beat * 6, life: 0, vx: -60 - Math.random() * 40, vy: -50 - Math.random() * 20 });
      }
    }
    for (const p of this.smoke) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += dt * 18;
    }
    this.smoke = this.smoke.filter((p) => p.life < 2.2 && p.y > -80);
  }

  draw(ctx, g) {
    const bx = this.bow;
    const W = CONFIG.waterY;
    const t = g.time;
    const beat = g.beat ?? 0;
    const bob = Math.sin(t * 1.7) * 3;

    // Smoke behind the boat.
    drawSmoke(ctx, this.smoke, 2.2);

    ctx.save();
    ctx.translate(bx, W + bob);
    // She rocks a little as she comes.
    ctx.translate(-260, 0);
    ctx.rotate(Math.sin(t * 1.7 + 1.3) * 0.006);
    ctx.translate(260, 0);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // The stacks pump on the beat, behind everything else.
    const stacks = cached("boat:stacks", STK.w, STK.h, paintStacks, 64);
    ctx.save();
    ctx.translate(STK.px, STK.py);
    ctx.scale(1 - beat * 0.04, 1 + beat * 0.06);
    ctx.drawImage(stacks.canvas, STK.x - STK.px, STK.y - STK.py, STK.w, STK.h);
    ctx.restore();

    const body = cached("boat:body", BODY_W, BODY_H, paintBody, 64);
    ctx.drawImage(body.canvas, -BODY_X, -BODY_Y, BODY_W, BODY_H);

    // The Captain at the wheelhouse window, a little aft of its middle: he
    // faces forward, and his pipe smoke needs the room in front of him.
    ctx.save();
    ctx.beginPath();
    ctx.rect(WIN.x + 2, WIN.y + 2, WIN.w - 4, WIN.h - 4);
    ctx.clip();
    this.drawCaptain(ctx, WIN.x + WIN.w / 2 - 12, WIN.y + WIN.h, g);
    ctx.restore();

    // A toot of the whistle: a burst of steam.
    if (this.tootT > 0) {
      const k = 1 - this.tootT / 0.7;
      const wx = HX + 101;
      const wy = -358;
      if (k < 0.55) {
        ctx.strokeStyle = C.ink;
        ctx.lineWidth = LINE.small;
        ctx.beginPath();
        for (const a of [-2.2, -1.57, -0.94]) {
          const r0 = 26 + k * 40;
          ctx.moveTo(wx + Math.cos(a) * r0, wy + Math.sin(a) * r0);
          ctx.lineTo(wx + Math.cos(a) * (r0 + 12), wy + Math.sin(a) * (r0 + 12));
        }
        ctx.stroke();
      }
      const grow = Math.min(1, k * 4) * Math.min(1, (1 - k) * 3);
      puff(ctx, [[wx + 2, wy - 6 - k * 22, (10 + k * 12) * grow], [wx + 15 + k * 6, wy - 14 - k * 28, (8 + k * 9) * grow]], C.paper, LINE.small, C.ink, C.silver);
    }

    // The Captain's pennant streams back from the staff on the wheelhouse:
    // paper, with one shadow fold along its lower edge and an ink dot.
    const flutter = (u) => Math.sin(t * 9 - u * 4) * 4 * u;
    const fly = (u) => FLAG.x - 2 - u * FLAG.len;
    const pennant = () => {
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const u = i / 8;
        ctx.lineTo(fly(u), FLAG.top + (u * FLAG.h) / 2 + flutter(u));
      }
      for (let i = 8; i >= 0; i--) {
        const u = i / 8;
        ctx.lineTo(fly(u), FLAG.top + FLAG.h - (u * FLAG.h) / 2 + flutter(u));
      }
      ctx.closePath();
    };
    pennant();
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = C.silver;
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      ctx.lineTo(fly(u), FLAG.top + FLAG.h - 7 - (u * (FLAG.h - 10)) / 2 + flutter(u));
    }
    ctx.lineTo(fly(1), FLAG.top + FLAG.h + 8);
    ctx.lineTo(fly(0), FLAG.top + FLAG.h + 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    pennant();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.small;
    ctx.stroke();
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.arc(fly(0.3), FLAG.top + FLAG.h / 2 - 1 + flutter(0.3), 3.4, 0, TAU);
    ctx.fill();

    // Sidewheel: the wheel turns behind the paddle box.
    ctx.save();
    ctx.beginPath();
    ctx.arc(WX, WY, R + 6, 0, TAU);
    ctx.clip();
    ctx.fillStyle = C.ink;
    ctx.fillRect(WX - R - 6, WY - 12, 2 * R + 12, R + 18);
    ctx.strokeStyle = C.silver;
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = this.wheel + (i * TAU) / 8;
      ctx.moveTo(WX, WY);
      ctx.lineTo(WX + Math.cos(a) * (R - 8), WY + Math.sin(a) * (R - 8));
    }
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = this.wheel + (i * TAU) / 8;
      if (Math.sin(a) < -0.2) continue; // behind the paddle box
      ctx.save();
      ctx.translate(WX + Math.cos(a) * (R - 10), WY + Math.sin(a) * (R - 10));
      ctx.rotate(a);
      ctx.beginPath();
      ctx.rect(-13, -10, 26, 20);
      ctx.fillStyle = C.paper;
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = LINE.small;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    const box = cached("boat:box", 260, 140, paintPaddleBox, 64);
    ctx.drawImage(box.canvas, WX - 130, WY - 130, 260, 140);

    // Foam under the wheel and at the bow: a row of round bumps under one
    // outline.
    const pulse = 1 + beat * 0.12;
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass ? C.paper : C.ink;
      const grow = pass ? 0 : 3.5;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const fx = WX - R + 4 + i * 36 + Math.sin(t * 9 + i) * 6;
        const fr = (13 + Math.sin(t * 11 + i * 2) * 4) * pulse + grow;
        ctx.moveTo(fx + fr, 5);
        ctx.arc(fx, 5, fr, 0, TAU);
      }
      // The bow wave, where the raked stem meets the water: small at the
      // front, so it never covers what the hero is standing on.
      for (let i = 0; i < 4; i++) {
        const fx = -50 - i * 23 + Math.sin(t * 8 + i * 1.7) * 2.5;
        const fr = ([4.5, 6.5, 11, 9][i] + Math.sin(t * 9 + i * 2.1) * (i < 2 ? 1.2 : 2.5)) * pulse + grow;
        ctx.moveTo(fx + fr, 6);
        ctx.arc(fx, 6, fr, 0, TAU);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  // The Captain, swaying in time.
  drawCaptain(ctx, x, y, g) {
    captain(ctx, x, y, g.time * (CONFIG.bpm / 120), 1.15);
  }
}

// ---------------------------------------------------------------- painted parts

function line(ctx, pts, w, color = C.ink) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

// The two black stacks with their flared crowns, painted apart from the
// body so they can pump on the beat.
function paintStacks(ctx) {
  ctx.translate(-STK.x, -STK.y);
  ctx.lineJoin = "round";
  // The spreader bar between them.
  ctx.fillStyle = C.ink;
  ctx.fillRect(STACKS[0], -346, STACKS[1] - STACKS[0], 6);
  for (const sx of STACKS) {
    const stack = shape.rect(sx - 14, -398, 28, 208);
    ctx.fillStyle = C.ink;
    ctx.fill(stack);
    // Crown: a flare with three round petals.
    ctx.beginPath();
    ctx.moveTo(sx - 14, -390);
    ctx.lineTo(sx - 21, -410);
    for (const k of [-1, 0, 1]) ctx.arc(sx + k * 14, -410, 7, Math.PI, 0);
    ctx.lineTo(sx + 14, -390);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    // One sheen down the lit side, and two paper bands.
    ctx.fillStyle = C.slate;
    ctx.fill(shape.round(sx - 9.5, -376, 4.5, 176, 2.2));
    ctx.fillStyle = C.paper;
    ctx.fillRect(sx - 12, -389, 24, 8);
    ctx.fillRect(sx - 12, -300, 24, 6);
  }
}

// Everything that does not move: hull, cabins, decks, wheelhouse.
function paintBody(ctx) {
  ctx.translate(BODY_X, BODY_Y);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Main cabin: a paper wall in the shadow of the deck above, with a row
  // of dark arched doorways.
  const cabin = shape.rect(CABIN.x0, CABIN.top, CABIN.x1 - CABIN.x0, DECK - CABIN.top + 6);
  ctx.fillStyle = C.paper;
  ctx.fill(cabin);
  ctx.fillStyle = C.silver;
  ctx.fillRect(CABIN.x0, CABIN.top, CABIN.x1 - CABIN.x0, 22);
  ctx.fillStyle = C.ink;
  for (let cx = CABIN.x1 - 40; cx > CABIN.x0 + 24; cx -= 66) {
    ctx.beginPath();
    ctx.moveTo(cx - 17, DECK + 2);
    ctx.lineTo(cx - 17, -105);
    ctx.arc(cx, -105, 17, Math.PI, 0);
    ctx.lineTo(cx + 17, DECK + 2);
    ctx.closePath();
    ctx.fill();
  }
  ink(ctx, cabin, LINE.big);

  // Hull: paper above, a silver strake, and a black boot along the water.
  // The prow is a low beak, raked far back to the waterline. At a high
  // meter the bow is under the hero: it must not rise over the ledge he
  // runs on (PROW_TOP), and it should hide as little as it can of a barrel
  // or raft under his feet.
  const hull = new Path2D();
  hull.moveTo(-906, DECK);
  hull.lineTo(-66, DECK);
  hull.quadraticCurveTo(-28, DECK, -1, PROW_TOP + 2.5);
  hull.quadraticCurveTo(4, PROW_TOP + 2, 2, PROW_TOP + 7);
  hull.quadraticCurveTo(-37, -51, -56, -8);
  hull.quadraticCurveTo(-61, 13, -90, 26);
  hull.lineTo(-906, 26);
  hull.closePath();
  ctx.fillStyle = C.paper;
  ctx.fill(hull);
  ctx.save();
  ctx.clip(hull);
  ctx.fillStyle = C.silver;
  ctx.fillRect(-910, -34, 940, 20);
  ctx.fillStyle = C.ink;
  ctx.fillRect(-910, -18, 940, 50);
  ctx.restore();
  ink(ctx, hull, LINE.big);
  // The anchor, hung from the side well back from the stem.
  const ax = -80;
  line(ctx, [[ax, -51], [ax, -31]], 4);
  line(ctx, [[ax - 7, -47], [ax + 7, -47]], 3.5);
  ctx.beginPath();
  ctx.moveTo(ax - 11, -38);
  ctx.quadraticCurveTo(ax, -22, ax + 11, -38);
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ax, -55.5, 4, 0, TAU);
  ctx.lineWidth = 3;
  ctx.stroke();

  // The boiler deck over the cabin, trimmed with gingerbread scallops.
  ctx.fillStyle = C.paper;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  for (let x = BOILER.x1 - 20; x > BOILER.x0 + 8; x -= 27) {
    ctx.beginPath();
    ctx.arc(x, BOILER.top + 13, 11, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  shapeCel(ctx, shape.round(BOILER.x0, BOILER.top, BOILER.x1 - BOILER.x0, 14, 5), { fill: C.silver, shade: C.ash, depth: 4 });

  // The texas: paper again, a shadow under its roof, square windows.
  const texas = shape.rect(TEXAS.x0, TEXAS.top, TEXAS.x1 - TEXAS.x0, BOILER.top - TEXAS.top + 2);
  ctx.fillStyle = C.paper;
  ctx.fill(texas);
  ctx.fillStyle = C.silver;
  ctx.fillRect(TEXAS.x0, TEXAS.top, TEXAS.x1 - TEXAS.x0, 12);
  ctx.fillStyle = C.ink;
  for (let x = TEXAS.x1 - 46; x > TEXAS.x0 + 14; x -= 58) ctx.fill(shape.round(x - 12, -200, 24, 26, 5));
  ink(ctx, texas, LINE.big);
  // A simple rail along the roof, aft of the stacks. It ends on its first
  // and last posts, so no stub of it sticks out past them.
  const posts = [];
  for (let x = -276; x > ROOF.x0 + 10; x -= 41) posts.push(x);
  for (const x of posts) line(ctx, [[x, ROOF.top], [x, ROOF.top - 22]], LINE.small);
  line(ctx, [[posts[0], ROOF.top - 22], [posts[posts.length - 1], ROOF.top - 22]], LINE.prop);
  shapeCel(ctx, shape.round(ROOF.x0, ROOF.top, ROOF.x1 - ROOF.x0, 13, 5), { fill: C.silver, shade: C.ash, depth: 4 });

  // The wheelhouse: a steam whistle behind a dark dome with a paper finial,
  // and the window the Captain glares out of (he is drawn live, over the
  // glass).
  shapeCel(ctx, shape.round(HX + 96, -352, 10, 28, 3), { fill: C.silver, shade: C.ash, depth: 3, line: LINE.small });
  ctx.fillStyle = C.ink;
  ctx.fill(shape.round(HX + 92, -358, 18, 8, 3));
  const dome = new Path2D();
  dome.moveTo(HX - 8, HOUSE.top + 2);
  dome.quadraticCurveTo(HX + 60, HOUSE.top - 64, HX + HOUSE.w + 8, HOUSE.top + 2);
  dome.closePath();
  cel(ctx, dome, { fill: C.ink, light: C.slate, bounds: [HX - 8, HOUSE.top - 31, HOUSE.w + 16, 33], depth: 9, gap: 5, line: LINE.small });
  ink(ctx, dome, LINE.small);
  // The flagstaff on the dome, with a ball at its foot and a small one on
  // top (the pennant is drawn live). It flies here, high and well aft, and
  // not from a jackstaff at the bow, where it would wave behind the hero's
  // head whenever the boat is close.
  line(ctx, [[FLAG.x, HOUSE.top - 36], [FLAG.x, FLAG.top - 5]], LINE.prop);
  shapeCel(ctx, shape.oval(FLAG.x, FLAG.top - 8, 4.6), { fill: C.paper, line: LINE.small });
  shapeCel(ctx, shape.oval(FLAG.x, HOUSE.top - 35, 7.5), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  const house = shape.round(HX, HOUSE.top, HOUSE.w, ROOF.top - HOUSE.top + 2, 6);
  shapeCel(ctx, house, { fill: C.paper, shade: C.silver, depth: 8, line: LINE.big });
  shapeCel(ctx, shape.round(WIN.x, WIN.y, WIN.w, WIN.h, 6), { fill: C.silver });
  shapeCel(ctx, shape.round(HX - 11, HOUSE.top - 5, HOUSE.w + 22, 11, 4.5), { fill: C.silver, shade: C.ash, depth: 3.5 });
}

// The sunburst paddle box, drawn over the turning wheel. Painted in a
// 260 x 140 box with the wheel's hub at (130, 130).
function paintPaddleBox(ctx) {
  ctx.translate(130, 130);
  ctx.lineJoin = "round";
  const cy = -10;
  const RB = R + 14;
  const box = new Path2D();
  box.moveTo(-RB, cy);
  box.arc(0, cy, RB, Math.PI, 0);
  box.closePath();
  box.bounds = [-RB, cy - RB, RB * 2, RB];
  ctx.fillStyle = C.silver;
  ctx.fill(box);
  // Seven rays, every other one paper.
  ctx.fillStyle = C.paper;
  for (let i = 0; i < 7; i += 2) {
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.arc(0, cy, RB - 13, Math.PI + (i * Math.PI) / 7, Math.PI + ((i + 1) * Math.PI) / 7);
    ctx.closePath();
    ctx.fill();
  }
  rimShade(ctx, box, alpha(C.ink, 0.2), 8, 10);
  // The rim of the box.
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  ctx.beginPath();
  ctx.arc(0, cy, RB - 13, Math.PI, 0);
  ctx.stroke();
  ink(ctx, box, LINE.big);
  // Hub.
  const hub = new Path2D();
  hub.moveTo(-30, cy);
  hub.arc(0, cy, 30, Math.PI, 0);
  hub.closePath();
  shapeCel(ctx, hub, { fill: C.paper });
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(0, cy, 13, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  // The guard along its foot.
  shapeCel(ctx, shape.round(-RB - 6, cy - 5, RB * 2 + 12, 12, 4.5), { fill: C.silver, shade: C.ash, depth: 4 });
}
