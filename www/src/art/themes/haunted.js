// Creaky Manor: a moonlit grand hall, a long way above its cellar.
//
// Back to front: the far wall of the hall (tall pointed windows onto a pale
// moonlit night, a portrait whose eyes follow you, a bookcase, candle
// sconces, a dark cornice with a scalloped pelmet over every window, one
// cobweb), and below the floor the dark void of the cellar; then the
// floorboards the hero runs on; and in front of it drifting mist and a low
// banister. The Captain rides a phantom train through the dark below.
//
// The rules are the River's (see ../scenery.js and ../../entities/dock.js):
//   Backdrop   Spooky through shapes, not through darkness. Behind the play
//              band (y 280..600) the wall is light and flat, nothing is
//              darker than ash, nothing has an outline, and farther is
//              paler: night sky, then trees, then wall, then furniture.
//              Darkness lives only at the top of the frame (the cornice and
//              the pelmets) and below the floor (the void).
//   Playfield  A paper top means "land here": every platform is a paper
//              tread over a darker face inside one ink outline. Ghosts are
//              paper with big ink eyes; chandeliers have a paper grab ring.
//   Dressing   Quieter than anything you can touch: see QUIET.
import { PALETTE as C } from "../palette.js";
import { CONFIG } from "../../config.js";
import { TAU, LINE, rng, makeLayer, layerRes, cached, shape, cel, shapeCel, ink, inkBehind, rope, tone, alpha } from "../ink.js";
import { registerChaser } from "../../entities/chasers.js";
import { Chaser, captain, drawSmoke } from "../../entities/chaser.js";
import { W, H, tile, sunDisc, drawMist } from "./common.js";

// The far wall: one plane, a quarter of the camera's speed.
const WALL = { w: 2720, parallax: 0.25 };
const CEIL = 48; // underside of the cornice
const WIN = { x0: 160, pitch: 680, w: 170, top: 150, sill: 462 }; // pointed windows, tile coordinates
const PELMET = { over: 46, band: 80, swag: 34 };
const SKIRT = 530; // top of the skirting board
const BASE = 558; // front edge of the far floor: the void starts below it
const FRONT = { w: 3400, top: 632, parallax: 1.35 };

// The value plan, far to near. tone(): 5 paper, 4 silver, 3 ash, 2 slate,
// 1 charcoal, 0 ink.
const NIGHT = [tone(4.2), tone(4.72)]; // the sky in the windows, top to bottom
const DISTANT = tone(4.05); // the hill outside
const TREES = tone(3.8); // bare trees outside: still a little paler than the wall
const WALL_FILL = tone(3.68);
const WAINSCOT = tone(3.46);
const CHAIR = tone(3.32); // the wainscot's top rail: darker than the wall, never a light line
const CEIL_SHADOW = tone(3.4);
const CASING = tone(3.3); // window frames and glazing bars
const SKIRTING = tone(3.15);
const FAR_FLOOR = tone(2.45);
const VOID = [tone(1.3), C.ink];
const WISP = alpha(C.silver, 0.13);
const FRAME = [tone(3.2), tone(3.52)]; // the portrait's frame, its lit inner edge
const PICTURE = tone(3.8);
const SITTER = [tone(3.3), tone(4.08)]; // coat and hat, face
const EYE = [tone(4.42), tone(2.6)]; // whites, pupils
const CASE = [tone(3.3), tone(3.08), tone(3.6)]; // bookcase: carcass, shadow side, cornice
const SHELF_IN = tone(3.12);
const BOOKS = [tone(3.62), tone(3.42), tone(3.76)];
const SCONCE = tone(3.2);
const WEB = [alpha(C.paper, 0.4), tone(4.45)]; // the web's sheet, its threads
const CORNICE = [C.charcoal, tone(1.75)];
const DRAPE = [C.charcoal, tone(1.7), tone(2.3)]; // pelmet, its rolled hem, the tassels
const GLOW = [alpha(C.paper, 0.5), alpha(C.paper, 0.22)]; // candle light: centre, and part way out
const FLASH = tone(3.05); // the trees outside, lit from behind by lightning

let L = null;
const WINDOWS = []; // the openings, for the lightning: { open, hill, tree, bars } in tile coordinates
const PORTRAITS = []; // painted eyes that follow the hero: { x, y, sp }

function paintAll() {
  const res = layerRes();
  L = { wall: paintWall(res), front: paintFront(res) };
}

// ---------------------------------------------------------------- helpers

function fill(ctx, path, color) {
  ctx.fillStyle = color;
  ctx.fill(path);
}

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function dot(ctx, x, y, r, color = C.ink) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function stroke(ctx, pts, w, color = C.ink) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

// Paint a sprite once, with its origin at (ox, oy) of a w x h box, and draw
// it with that origin at (x, y). The key names everything the picture
// depends on.
function stamp(ctx, key, w, h, ox, oy, x, y, paint) {
  const spr = cached(key, w, h, (c) => {
    c.translate(ox, oy);
    paint(c);
  });
  ctx.drawImage(spr.canvas, x - ox, y - oy, w, h);
}

// A pointed window or door: straight sides up to the springing line, then
// two arcs meeting at the apex (top). path.spring is the springing line.
function archPath(x, top, w, bottom, R = w * 0.8) {
  const half = w / 2;
  const rise = Math.sqrt(R * R - (R - half) ** 2);
  const spring = top + rise;
  const p = new Path2D();
  p.moveTo(x, bottom);
  p.lineTo(x, spring);
  p.arc(x + R, spring, R, Math.PI, Math.atan2(-rise, half - R));
  p.arc(x + w - R, spring, R, Math.atan2(-rise, R - half), 0);
  p.lineTo(x + w, bottom);
  p.closePath();
  p.spring = spring;
  return p;
}

// Candle light: a softly feathered paper disc.
function glow(ctx, x, y, r) {
  const spr = cached("hm:glow", 128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, GLOW[0]);
    g.addColorStop(0.4, GLOW[1]);
    g.addColorStop(1, alpha(C.paper, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  ctx.drawImage(spr.canvas, x - r, y - r, r * 2, r * 2);
}

// A candle flame: a paper teardrop that flickers, standing on (x, y).
function flame(ctx, x, y, t, line = C.ink, s = 1) {
  const k = 1 + Math.sin(t * 13 + x * 0.7) * 0.12;
  const top = y - 14 * k * s;
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.bezierCurveTo(x + 6.5 * s, y - 7 * s, x + 6 * s, y, x, y);
  ctx.bezierCurveTo(x - 6 * s, y, x - 6.5 * s, y - 7 * s, x, top);
  ctx.closePath();
  ctx.fillStyle = C.paper;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = LINE.thin;
  ctx.lineJoin = "round";
  ctx.stroke();
}

// An iron chain from (x0, y0) to (x1, y1): links alternately seen face on
// (an open ring) and edge on (a slim bar).
function chain(ctx, x0, y0, x1, y1) {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 11));
  const a = Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2;
  ctx.save();
  ctx.strokeStyle = C.ink;
  ctx.fillStyle = C.ink;
  ctx.lineWidth = LINE.small;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    ctx.beginPath();
    ctx.ellipse(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, i % 2 ? 2.3 : 4.6, 7.4, a, 0, TAU);
    if (i % 2) ctx.fill();
    else ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- the far wall

function paintWall(res) {
  const { w } = WALL;
  const lay = makeLayer(w, H, res);
  const { ctx } = lay;
  const r = rng(13);
  WINDOWS.length = 0;
  PORTRAITS.length = 0;
  // A flat light wall, a wainscot below the chair rail, the skirting and
  // the front edge of the far floor.
  rect(ctx, 0, 0, w, BASE, WALL_FILL);
  rect(ctx, 0, WIN.sill, w, SKIRT - WIN.sill, WAINSCOT);
  rect(ctx, 0, WIN.sill - 3, w, 6, CHAIR);
  rect(ctx, 0, SKIRT, w, BASE - SKIRT, SKIRTING);
  rect(ctx, 0, BASE - 7, w, 7, FAR_FLOOR);
  // The void below the floor: charcoal into ink, a few wisps of mist.
  const g = ctx.createLinearGradient(0, BASE, 0, H);
  g.addColorStop(0, VOID[0]);
  g.addColorStop(1, VOID[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, BASE, w, H - BASE);
  for (let x = 140; x < w - 200; x += r.range(480, 700)) wisp(ctx, x, r.range(612, 676), r.range(170, 260), r);
  // Four windows (a moon in every other one, so two never share a
  // screen), one portrait and one bookcase as far apart as they can be,
  // and a candle sconce between the other windows.
  for (let i = 0; i < 4; i++) windowAt(ctx, WIN.x0 + i * WIN.pitch, i % 2 === 0, r);
  portrait(ctx, WIN.x0 + WIN.w + (WIN.pitch - WIN.w) / 2, 182, 112, 140);
  sconce(ctx, WIN.x0 + WIN.pitch + WIN.w + (WIN.pitch - WIN.w) / 2, 322);
  bookcase(ctx, WIN.x0 + 2 * WIN.pitch + WIN.w + (WIN.pitch - WIN.w) / 2, 250, 188);
  sconce(ctx, WIN.x0 + 3 * WIN.pitch + WIN.w + (WIN.pitch - WIN.w) / 2, 322);
  // The ceiling: a dark cornice with a crisp shadow under it, a scalloped
  // pelmet over every window, and one cobweb in a corner.
  rect(ctx, 0, 0, w, CEIL, CORNICE[0]);
  rect(ctx, 0, CEIL - 12, w, 12, CORNICE[1]);
  rect(ctx, 0, CEIL, w, 9, CEIL_SHADOW);
  for (let i = 0; i < 4; i++) pelmet(ctx, WIN.x0 + i * WIN.pitch - PELMET.over, WIN.w + PELMET.over * 2);
  cobweb(ctx, WIN.x0 + WIN.pitch - PELMET.over, CEIL, r);
  return lay;
}

// A low wisp of mist drifting in the void.
function wisp(ctx, x, y, len, r) {
  const p = shape.lobes([0, 1, 2, 3].map((k) => [x + (k * len) / 3, y + r.range(-3, 3), len * 0.26, r.range(5, 9)]));
  fill(ctx, p, WISP);
}

function windowAt(ctx, x, moon, r) {
  const { w, top, sill } = WIN;
  const open = archPath(x, top, w, sill);
  // The frame: an even band all round the opening.
  ctx.save();
  ctx.strokeStyle = CASING;
  ctx.lineWidth = 26;
  ctx.lineJoin = "round";
  ctx.stroke(open);
  ctx.restore();
  // The night outside: a pale sky, the moon, a low hill and one bare tree.
  ctx.save();
  ctx.clip(open);
  const g = ctx.createLinearGradient(0, top, 0, sill);
  g.addColorStop(0, NIGHT[0]);
  g.addColorStop(1, NIGHT[1]);
  ctx.fillStyle = g;
  ctx.fillRect(x, top, w, sill - top);
  if (moon) sunDisc(ctx, x + w * 0.58, open.spring - 12, 38);
  const hill = new Path2D();
  hill.moveTo(x, sill);
  hill.lineTo(x, sill - 30);
  hill.quadraticCurveTo(x + w * 0.45, sill - 58, x + w, sill - 40);
  hill.lineTo(x + w, sill);
  hill.closePath();
  fill(ctx, hill, DISTANT);
  const tree = treePath(x + w * (r() < 0.5 ? 0.27 : 0.73), sill - 42, r.range(160, 200), r);
  fill(ctx, tree, TREES);
  const bars = new Path2D();
  bars.rect(x + w / 2 - 3.5, top, 7, sill - top);
  bars.rect(x, open.spring - 3.5, w, 7);
  bars.rect(x, (open.spring + sill) / 2 - 3.5, w, 7);
  fill(ctx, bars, CASING);
  ctx.restore();
  // The sill, in the frame's tone: a light one would read as a ledge.
  rect(ctx, x - 22, sill - 6, w + 44, 12, CASING);
  WINDOWS.push({ open, hill, tree, bars, x });
}

// A bare tree: tapering limbs that fork three times, all one flat shape.
function treePath(x, base, h, r) {
  const p = new Path2D();
  const limb = (x0, y0, ang, len, w, depth) => {
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    const w1 = w * 0.62;
    p.moveTo(x0 + (nx * w) / 2, y0 + (ny * w) / 2);
    p.lineTo(x1 + (nx * w1) / 2, y1 + (ny * w1) / 2);
    p.arc(x1, y1, w1 / 2, ang + Math.PI / 2, ang - Math.PI / 2, true);
    p.lineTo(x0 - (nx * w) / 2, y0 - (ny * w) / 2);
    p.closePath();
    if (depth <= 0) return;
    limb(x1, y1, ang - r.range(0.38, 0.7), len * 0.7, w1, depth - 1);
    limb(x1, y1, ang + r.range(0.32, 0.62), len * 0.64, w1 * 0.9, depth - 1);
  };
  limb(x, base, -Math.PI / 2 + r.range(-0.12, 0.12), h * 0.4, h * 0.09, 3);
  return p;
}

// A pelmet: a straight band under the cornice and three deep swags, each
// with a rolled hem, and a tassel wherever two swags meet.
function pelmet(ctx, x, w) {
  const { band, swag } = PELMET;
  const n = 3;
  const sw = w / n;
  const p = new Path2D();
  p.moveTo(x, CEIL - 12);
  p.lineTo(x + w, CEIL - 12);
  p.lineTo(x + w, band);
  for (let i = n - 1; i >= 0; i--) p.quadraticCurveTo(x + (i + 0.5) * sw, band + swag * 2, x + i * sw, band);
  p.closePath();
  fill(ctx, p, DRAPE[0]);
  ctx.save();
  ctx.clip(p);
  ctx.fillStyle = DRAPE[1];
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x0 = x + i * sw;
    const mx = x0 + sw / 2;
    ctx.moveTo(x0, band);
    ctx.quadraticCurveTo(mx, band + swag * 2, x0 + sw, band);
    ctx.lineTo(x0 + sw, band - 12);
    ctx.quadraticCurveTo(mx, band + swag * 2 - 22, x0, band - 12);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
  // The tassels where the swags meet are drawn live: see tassels().
}

// One bold cobweb in the corner between the cornice and a pelmet's side: a
// pale sheet, five spokes and two sagging rings, and a spider on a thread.
function cobweb(ctx, cx, cy, r) {
  const rx = 118;
  const ry = 58;
  const n = 5;
  const end = (k, f = 1) => {
    const a = Math.PI - (k / (n - 1)) * (Math.PI / 2);
    return [cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f];
  };
  const ring = (t, f, sag) => {
    for (let k = 0; k < n; k++) {
      const [x, y] = end(k, f);
      if (k === 0) t.moveTo(x, y);
      else {
        const [px, py] = end(k - 1, f);
        t.quadraticCurveTo((x + px) / 2 + (cx - (x + px) / 2) * sag, (y + py) / 2 + (cy - (y + py) / 2) * sag, x, y);
      }
    }
  };
  const sheet = new Path2D();
  sheet.moveTo(cx, cy);
  sheet.lineTo(...end(0));
  ring(sheet, 1, 0.22);
  sheet.closePath();
  fill(ctx, sheet, WEB[0]);
  const threads = new Path2D();
  for (let k = 0; k < n; k++) {
    threads.moveTo(cx, cy);
    threads.lineTo(...end(k));
  }
  ring(threads, 0.42, 0.2);
  ring(threads, 0.74, 0.2);
  ring(threads, 1, 0.22);
  ctx.save();
  ctx.strokeStyle = WEB[1];
  ctx.lineWidth = 3.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(threads);
  // The spider, dangling from the outer ring.
  const [sx, sy] = end(1.6, 0.86);
  const hang = sy + 46 + r.range(0, 12);
  ctx.strokeStyle = WEB[1];
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, hang - 6);
  ctx.stroke();
  ctx.strokeStyle = C.slate;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      ctx.moveTo(sx, hang + k * 2.5);
      ctx.quadraticCurveTo(sx + s * 9, hang - 5 + k * 4, sx + s * 11, hang + 3 + k * 5);
    }
  }
  ctx.stroke();
  ctx.restore();
  dot(ctx, sx, hang + 3, 6.5, C.slate);
  dot(ctx, sx, hang - 4, 4, C.slate);
}

// A portrait in a heavy frame: a gentleman in a top hat. His eyes are left
// blank: the pupils are drawn live, so they follow the hero.
function portrait(ctx, cx, top, w, h) {
  const x = cx - w / 2;
  fill(ctx, shape.round(x - 15, top - 15, w + 30, h + 30, 5), FRAME[0]);
  rect(ctx, x - 6, top - 6, w + 6, 6, FRAME[1]);
  rect(ctx, x - 6, top - 6, 6, h + 6, FRAME[1]);
  rect(ctx, x, top, w, h, PICTURE);
  const hy = top + h * 0.46; // face centre
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, top, w, h);
  ctx.clip();
  const sitter = new Path2D();
  sitter.ellipse(cx, top + h + 8, w * 0.47, h * 0.36, 0, Math.PI, 0);
  sitter.rect(cx - w * 0.16, hy - w * 0.6, w * 0.32, w * 0.36);
  sitter.ellipse(cx, hy - w * 0.25, w * 0.27, w * 0.05, 0, 0, TAU);
  fill(ctx, sitter, SITTER[0]);
  fill(ctx, shape.oval(cx, hy, w * 0.19, w * 0.24), SITTER[1]);
  // A drooping moustache.
  const m = new Path2D();
  m.moveTo(cx, hy + w * 0.07);
  m.quadraticCurveTo(cx + w * 0.14, hy + w * 0.04, cx + w * 0.15, hy + w * 0.15);
  m.quadraticCurveTo(cx + w * 0.07, hy + w * 0.1, cx, hy + w * 0.12);
  m.quadraticCurveTo(cx - w * 0.07, hy + w * 0.1, cx - w * 0.15, hy + w * 0.15);
  m.quadraticCurveTo(cx - w * 0.14, hy + w * 0.04, cx, hy + w * 0.07);
  fill(ctx, m, SITTER[0]);
  const sp = w * 0.085;
  for (const s of [-1, 1]) fill(ctx, shape.oval(cx + s * sp, hy - w * 0.04, sp * 0.72, sp * 0.52), EYE[0]);
  ctx.restore();
  PORTRAITS.push({ x: cx, y: hy - w * 0.04, sp });
}

// A tall bookcase standing on the far floor: a plain carcass, three shelves
// and the books as a few flat blocks with stepped tops.
function bookcase(ctx, cx, top, w) {
  const x = cx - w / 2;
  const bottom = BASE - 7;
  rect(ctx, x, top, w, bottom - top, CASE[0]);
  rect(ctx, x + w - 14, top, 14, bottom - top, CASE[1]);
  fill(ctx, shape.round(x - 10, top - 14, w + 20, 16, 3), CASE[2]);
  rect(ctx, x - 4, bottom - 18, w + 8, 18, CASE[2]);
  const rows = [[top + 18, 64], [top + 96, 64]];
  const sets = [
    [[0.05, 0.36, 50, 0], [0.44, 0.62, 56, 1], [0.72, 0.94, 44, 2]],
    [[0.06, 0.46, 54, 2], [0.62, 0.86, 48, 0]],
  ];
  rows.forEach(([oy, oh], i) => {
    const ix = x + 14;
    const iw = w - 40;
    rect(ctx, ix, oy, iw, oh, SHELF_IN);
    for (const [u0, u1, bh, c] of sets[i]) {
      const bx0 = ix + iw * u0;
      const bx1 = ix + iw * u1;
      const step = (bx1 - bx0) / 3;
      const p = shape.poly([
        [bx0, oy + oh],
        [bx0, oy + oh - bh],
        [bx0 + step, oy + oh - bh],
        [bx0 + step, oy + oh - bh + 7],
        [bx0 + step * 2, oy + oh - bh + 7],
        [bx0 + step * 2, oy + oh - bh + 3],
        [bx1, oy + oh - bh + 3],
        [bx1, oy + oh],
      ]);
      fill(ctx, p, BOOKS[c]);
    }
  });
  // The cupboard below: two plain doors.
  const cy = top + 176;
  const dw = (w - 40) / 2;
  for (const dx of [x + 14, x + 14 + dw + 4]) {
    rect(ctx, dx, cy, dw - 4, bottom - 24 - cy, tone(3.42));
    rect(ctx, dx + dw - 16, cy + 40, 6, 6, CASE[1]);
  }
}

// A candle on a wall bracket, in its own pool of light.
function sconce(ctx, x, y) {
  glow(ctx, x, y - 34, 60);
  fill(ctx, shape.oval(x, y + 6, 13, 20), SCONCE);
  fill(ctx, shape.round(x - 3, y - 6, 6, 22, 3), SCONCE);
  fill(ctx, shape.oval(x, y - 6, 14, 5), SCONCE);
  fill(ctx, shape.round(x - 5, y - 30, 10, 24, 2), tone(4.1));
  const f = new Path2D();
  f.moveTo(x, y - 46);
  f.bezierCurveTo(x + 6, y - 38, x + 5.5, y - 32, x, y - 32);
  f.bezierCurveTo(x - 5.5, y - 32, x - 6, y - 38, x, y - 46);
  fill(ctx, f, C.paper);
}

// ---------------------------------------------------------------- foreground

function paintFront(res) {
  // Stretches of banister in the very front, low in the frame: dark
  // silhouettes with a rim of light along the top, below everything that
  // is played on.
  const h = H - FRONT.top;
  const lay = makeLayer(FRONT.w, h, res);
  const { ctx } = lay;
  const r = rng(73);
  for (let x0 = 260; x0 < FRONT.w - 700; x0 += r.range(1150, 1550)) balustrade(ctx, x0, r.range(420, 560), h);
  return lay;
}

function balustrade(ctx, x0, len, h) {
  const rail = 16; // top of the handrail
  const lit = tone(1.0);
  for (let x = x0 + 30; x < x0 + len - 24; x += 36) {
    const top = rail + 12;
    const p = new Path2D();
    p.moveTo(x - 5, top);
    p.quadraticCurveTo(x - 4, top + 12, x - 11, top + 26);
    p.quadraticCurveTo(x - 14, top + 38, x - 6, top + 46);
    p.lineTo(x - 8, top + 52);
    p.lineTo(x - 7, h + 4);
    p.lineTo(x + 7, h + 4);
    p.lineTo(x + 8, top + 52);
    p.lineTo(x + 6, top + 46);
    p.quadraticCurveTo(x + 14, top + 38, x + 11, top + 26);
    p.quadraticCurveTo(x + 4, top + 12, x + 5, top);
    p.closePath();
    fill(ctx, p, C.ink);
    ctx.save();
    ctx.clip(p);
    rect(ctx, x - 16, top, 10, h, lit);
    ctx.restore();
  }
  fill(ctx, shape.round(x0 - 8, rail, len + 16, 14, 7), C.ink);
  stroke(ctx, [[x0 - 2, rail + 2], [x0 + len + 2, rail + 2]], 2.5, tone(2.1));
  for (const nx of [x0 - 6, x0 + len + 6]) {
    fill(ctx, shape.rect(nx - 15, rail - 6, 30, h), C.ink);
    rect(ctx, nx - 15, rail - 6, 9, h, lit);
    fill(ctx, shape.round(nx - 19, rail - 12, 38, 9, 3), C.ink);
    dot(ctx, nx, rail - 24, 13, C.ink);
    dot(ctx, nx - 4, rail - 28, 4, tone(2.1));
  }
}

// ---------------------------------------------------------------- drawing

function flash(t) {
  // A soft lightning flicker every ten seconds or so (never a strobe).
  const k = t % 10.5;
  if (k > 0.5) return 0;
  return k < 0.12 ? 0.8 : k < 0.2 ? 0.2 : Math.max(0, 0.5 - (k - 0.2) * 1.6);
}

export function drawBackground(ctx, camX, g) {
  if (!L) paintAll();
  const off = camX * WALL.parallax;
  tile(ctx, L.wall, off, 0);
  const f = flash(g.time);
  const hx = g.hero.x - camX;
  const hy = g.hero.y - 100;
  const w = WALL.w;
  for (let bx = -(((off % w) + w) % w); bx < W; bx += w) {
    if (f > 0) {
      // Lightning: the windows flare white and the trees stand out dark.
      for (const win of WINDOWS) {
        if (bx + win.x > W || bx + win.x + WIN.w < 0) continue;
        ctx.save();
        ctx.translate(bx, 0);
        ctx.clip(win.open);
        ctx.globalAlpha = f;
        rect(ctx, win.x, WIN.top, WIN.w, WIN.sill - WIN.top, C.paper);
        fill(ctx, win.hill, FLASH);
        fill(ctx, win.tree, FLASH);
        fill(ctx, win.bars, CASING);
        ctx.restore();
      }
    }
    // Painted pupils that follow the hero.
    for (const p of PORTRAITS) {
      const px = bx + p.x;
      if (px < -100 || px > W + 100) continue;
      const a = Math.atan2(hy - p.y, hx - px);
      for (const s of [-1, 1]) dot(ctx, px + s * p.sp + Math.cos(a) * p.sp * 0.3, p.y + Math.sin(a) * p.sp * 0.16, p.sp * 0.34, EYE[1]);
    }
    tassels(ctx, bx, g);
  }
  // The phantom train's headlamp throws its light along the wall, and its
  // plume drifts back over the wall too: both behind everything that is
  // played on, so no note, reel, hook or ghost ever goes under them.
  if (g.boat) {
    const [lx, ly] = LOCO.lamp;
    beam(ctx, g.boat.bow + lx, CONFIG.waterY + ly + Math.sin(g.time * 9) * 1.5, g.time);
    if (g.boat.smoke) drawSmoke(ctx, g.boat.smoke, 2, () => SMOKE, { line: LINE.small, outline: C.slate });
  }
  if (f > 0) rect(ctx, 0, 0, W, H, alpha(C.paper, f * 0.08));
}

// The pelmets' tassels, drawn live so that they swing on the beat: each
// beat kicks their tips 2 px, one way and then the other.
function tassels(ctx, bx, g) {
  const { band, over } = PELMET;
  const span = WIN.w + over * 2;
  const sw = span / 3;
  const kick = 2 * (g.beat ?? 0) * (Math.floor(g.beatCount ?? 0) % 2 ? 1 : -1);
  const top = band - 4;
  const at = (x, y) => [x + (kick * (y - top)) / 28, y];
  ctx.fillStyle = DRAPE[2];
  for (let i = 0; i < 4; i++) {
    const x0 = bx + WIN.x0 + i * WIN.pitch - over;
    if (x0 > W + 20 || x0 + span < -20) continue;
    for (let k = 0; k <= 3; k++) {
      const tx = x0 + k * sw;
      ctx.fillRect(tx - 1.5, top, 3, 10);
      const p = [at(tx, band + 4), at(tx + 9, band + 10), at(tx + 7, band + 24), at(tx, band + 24), at(tx - 7, band + 24), at(tx - 9, band + 10)];
      ctx.beginPath();
      ctx.moveTo(...p[0]);
      ctx.bezierCurveTo(...p[1], ...p[2], ...p[3]);
      ctx.bezierCurveTo(...p[4], ...p[5], ...p[0]);
      ctx.fill();
    }
  }
}

export function drawForeground(ctx, camX, g) {
  if (!L) paintAll();
  drawMist(ctx, camX, g, { top: 606, color: C.silver, dark: C.ink, depth: 0.75, amount: 0.4 });
  tile(ctx, L.front, camX * FRONT.parallax, FRONT.top);
}

// ---------------------------------------------------------------- platforms

const DECK = { slab: 30, tread: 11, shadow: 12, post: 24, pitch: 230 };
const POST = [tone(2.45), tone(1.85)]; // the posts that hold the floor up out of the dark

// A board you can stand on: a paper tread over a darker face, inside one
// ink outline. Every platform in the manor is built on it.
function board(ctx, x, y, w, h, { tread = Math.round(h * 0.4), r = 6, face = C.silver, shade = C.ash, line = LINE.prop } = {}) {
  const p = shape.round(x, y, w, h, r);
  cel(ctx, p, { fill: face, shade, depth: Math.min(5, (h - tread) * 0.4) });
  ctx.save();
  ctx.clip(p);
  rect(ctx, x, y, w, tread, C.paper);
  ctx.restore();
  stroke(ctx, [[x + 1, y + tread], [x + w - 1, y + tread]], LINE.detail);
  ink(ctx, p, line);
  return p;
}

// A stretch of floor: a thick slab on posts that run down into the void.
// Its top left corner is at the origin; it reaches `depth` px down.
function paintFloor(ctx, w, depth) {
  const n = Math.max(2, Math.round(w / DECK.pitch) + 1);
  const inset = Math.min(36, w * 0.22);
  for (let i = 0; i < n; i++) {
    const px = inset + ((w - inset * 2) * i) / (n - 1);
    shapeCel(ctx, shape.rect(px - DECK.post / 2, DECK.slab, DECK.post, depth - DECK.slab), { fill: POST[0], shade: POST[1], depth: 9, line: LINE.small });
  }
  rect(ctx, 6, DECK.slab - 2, w - 12, DECK.shadow + 2, C.charcoal);
  board(ctx, 0, 0, w, DECK.slab, { tread: DECK.tread });
  // A few board seams on the face.
  const r = rng(w);
  ctx.beginPath();
  for (let sx = r.range(70, 130); sx < w - 50; sx += r.range(130, 200)) {
    ctx.moveTo(sx, DECK.tread);
    ctx.lineTo(sx, DECK.slab);
  }
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.detail;
  ctx.stroke();
}

function ledge(ctx, d) {
  const depth = H - d.y + 12;
  stamp(ctx, `hm:floor:${d.w}:${depth}`, d.w + 12, depth + 8, 6, 6, d.x, d.y, (c) => paintFloor(c, d.w, depth));
}

// A steamer trunk: a paper lid over a silver body, two dark straps and a
// lock. One that can be smashed is split by a crack with the dark inside
// showing.
function paintTrunk(ctx, w, h, cracked) {
  const body = board(ctx, 0, 0, w, h, { tread: 13, r: 9 });
  ctx.save();
  ctx.clip(body);
  for (const u of [0.24, 0.76]) rect(ctx, w * u - 4, 13, 8, h - 13, C.ink);
  if (cracked) {
    const pts = [[0.52, 0, 2], [0.42, 0.22, 5], [0.58, 0.42, 8], [0.42, 0.62, 8], [0.56, 0.82, 5], [0.48, 1, 2]].map(([u, v, hw]) => [w * u, h * v, hw]);
    fill(ctx, shape.poly([...pts.map(([x, y, hw]) => [x - hw, y]), ...pts.map(([x, y, hw]) => [x + hw, y]).reverse()]), C.ink);
    stroke(ctx, [[w * 0.58, h * 0.42], [w * 0.78, h * 0.36], [w * 0.88, h * 0.44]], LINE.detail);
    stroke(ctx, [[w * 0.42, h * 0.62], [w * 0.22, h * 0.7]], LINE.detail);
  }
  ctx.restore();
  if (!cracked) {
    shapeCel(ctx, shape.round(w / 2 - 8, 7, 16, 16, 3), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
    dot(ctx, w / 2, 16, 2.4);
  }
}

function block(ctx, b) {
  // A trunk on legs: its stand goes in first, under it. crate.js draws it
  // through skins.blockLegs just before this; with a crate.js that does
  // not, the trunk draws its own.
  if (b.legs && legsDrawn !== b) blockLegs(ctx, b);
  legsDrawn = null;
  stamp(ctx, `hm:trunk:${b.w}:${b.h}:${!!b.breakable}`, b.w + 12, b.h + 12, 6, 6, b.x, b.y, (c) => paintTrunk(c, b.w, b.h, b.breakable));
}

// A trunk on legs (b.legs) standing on b.footY: the trunk on a little stand,
// a silver rail tucked under it and a turned silver leg on a ball foot at
// each end, round a slate hollow with the trunk's charcoal shadow across its
// top, so the crawl space reads at a glance as an opening to slide through,
// not as more trunk. Nothing crosses the opening. Without footY it stands
// 56 px up, as crate.js's default does.
const STAND = { clear: 56, inset: 7, leg: 8, band: 14 }; // leg: half the width of a leg's widest turning
let legsDrawn = null; // the trunk whose legs blockLegs has just drawn

function blockLegs(ctx, b) {
  legsDrawn = b;
  const top = b.y + b.h;
  const depth = Math.round((b.footY ?? top + STAND.clear) - top);
  if (depth < 12) return;
  stamp(ctx, `hm:stand:${b.w}:${depth}`, b.w + 12, depth + 18, 6, 12, b.x, top, (c) => paintStand(c, b.w, depth));
}

// Local coordinates: the trunk's bottom left corner is the origin; the
// floor is `depth` below it.
function paintStand(ctx, w, depth) {
  const { inset, leg, band } = STAND;
  const hollow = shape.round(inset + leg, -6, w - (inset + leg) * 2, depth + 6, 6);
  fill(ctx, hollow, C.slate);
  ctx.save();
  ctx.clip(hollow);
  rect(ctx, 0, -6, w, band + 6, C.charcoal);
  ctx.restore();
  // The legs: a collar, a vase, a ring and a ball foot on one turned shaft,
  // outlined as one silhouette.
  const span = depth - 4;
  for (const cx of [inset + leg, w - inset - leg]) {
    const parts = [
      shape.rect(cx - leg * 0.5, -6, leg, span),
      shape.round(cx - leg * 0.85, -6, leg * 1.7, 12, 3),
      shape.oval(cx, 4 + span * 0.36, leg, span * 0.2),
      shape.round(cx - leg * 0.8, depth - 17, leg * 1.6, 5, 2.5),
      shape.oval(cx, depth - 5.5, leg * 0.9, 5.5),
    ];
    for (const p of parts) inkBehind(ctx, p, LINE.prop);
    for (const p of parts) cel(ctx, p, { fill: C.silver, shade: C.ash });
  }
  // The rail the trunk sits on, showing just under it.
  shapeCel(ctx, shape.round(3, -8, w - 6, 12, 3), { fill: C.silver, shade: C.ash, depth: 3, line: LINE.prop });
}

// A rotten stretch of floor that has already snapped in the middle: two
// halves sagging toward the break. Drawn centred on x = 0, top at y = 0.
function paintRotten(ctx, w) {
  const len = w / 2 - 3;
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate((d * w) / 2, 0);
    ctx.rotate(-d * 0.05);
    const half = shape.poly([[0, 0], [-d * len, 0], [-d * (len - 7), 7], [-d * (len + 1), 14], [-d * (len - 6), 21], [-d * (len - 1), 26], [0, 26]]);
    cel(ctx, half, { fill: tone(3.55), shade: tone(3.0), depth: 5 });
    ctx.save();
    ctx.clip(half);
    rect(ctx, -len - 10, 0, len * 2 + 20, 10, C.paper);
    ctx.restore();
    stroke(ctx, [[-d * 2, 10], [-d * (len - 5), 10]], LINE.detail);
    // One split in the face.
    stroke(ctx, [[-d * len * 0.38, 10], [-d * len * 0.46, 26]], LINE.detail);
    ink(ctx, half);
    ctx.restore();
  }
}

function crumble(ctx, c) {
  const w = c.w;
  stamp(ctx, `hm:rotten:${w}`, w + 24, 48, 12 + w / 2, 10, 0, 0, (k) => paintRotten(k, w));
}

// A chandelier to swing from: a silver frame of four scrolled arms with
// paper candles, a paper grab ring hanging under it, and a chain up out of
// the frame. Painted with the ring's centre at the origin.
const CANDLES = [[-70, -100], [-38, -112], [38, -112], [70, -100]]; // flame bases

function paintChandelier(ctx) {
  const arms = new Path2D();
  for (const s of [-1, 1]) {
    arms.moveTo(s * 8, -60);
    arms.quadraticCurveTo(s * 40, -54, s * 38, -88);
    arms.moveTo(s * 16, -58);
    arms.quadraticCurveTo(s * 72, -52, s * 70, -78);
  }
  const parts = [
    shape.round(-5, -122, 10, 64, 4), // stem
    shape.oval(0, -96, 9, 7), // knop
    shape.oval(0, -126, 7), // crown
    shape.oval(0, -38, 7), // finial
    ...CANDLES.map(([x, y]) => shape.oval(x, y + 16, 12, 4.5)), // cups
  ];
  const bowl = new Path2D();
  bowl.moveTo(-38, -64);
  bowl.quadraticCurveTo(-30, -36, 0, -38);
  bowl.quadraticCurveTo(30, -36, 38, -64);
  bowl.closePath();
  bowl.size = 26;
  // One outline round the whole frame, then the fills.
  ctx.lineCap = "round";
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 7 + LINE.prop * 2;
  ctx.stroke(arms);
  for (const p of [...parts, bowl]) inkBehind(ctx, p);
  ctx.strokeStyle = C.silver;
  ctx.lineWidth = 7;
  ctx.stroke(arms);
  for (const p of parts) cel(ctx, p, { fill: C.silver, shade: C.ash });
  cel(ctx, bowl, { fill: C.silver, shade: C.ash });
  stroke(ctx, [[-36, -63], [36, -63]], LINE.detail);
  for (const [x, y] of CANDLES) shapeCel(ctx, shape.round(x - 5, y - 2, 10, 18, 2), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
}

// The grab ring and the rod it hangs from, painted apart from the frame so
// the frame can bob on the beat while the ring stays exactly where it is.
function paintRing(ctx) {
  stroke(ctx, [[0, -34], [0, -14]], 5);
  const ring = new Path2D();
  ring.arc(0, 0, 15, 0, TAU);
  ring.moveTo(7.5, 0);
  ring.arc(0, 0, 7.5, 0, TAU, true);
  cel(ctx, ring, { fill: C.paper, shade: C.silver, bounds: [-15, -15, 30, 30], depth: 3.5 });
  ink(ctx, ring);
}

function hook(ctx, k, g) {
  const swung = g.hero?.swing?.hook === k;
  const sw = swung ? 0 : Math.sin(g.time * 1.2 + k.x) * 3;
  const x = k.x + sw;
  const dip = 2 * (g.beat ?? 0); // the crown and candles dip on the beat
  chain(ctx, k.x + sw * 0.15, -20, x, k.y - 132 + dip);
  for (const [cx, cy] of CANDLES) glow(ctx, x + cx, k.y + cy - 7 + dip, 30);
  stamp(ctx, "hm:chandelier:ring", 40, 60, 20, 40, x, k.y, paintRing);
  stamp(ctx, "hm:chandelier", 172, 130, 86, 140, x, k.y + dip, paintChandelier);
  for (const [cx, cy] of CANDLES) flame(ctx, x + cx, k.y + cy + dip, g.time);
  if (!g.hero?.swing && g.hero && g.hero.x < k.x && k.x - g.hero.x < 420) {
    // A glint on the ring so players notice it.
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.45 * Math.sin(g.time * 6);
    ctx.strokeStyle = C.paper;
    ctx.lineWidth = LINE.small;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(x, k.y, 22, -2.5, -1.2);
    ctx.stroke();
    ctx.restore();
  }
}

// A dumbwaiter: a cabinet with a dark hatch, its roof a board you can ride,
// hauled on two ropes.
function lift(ctx, l) {
  const { w } = l;
  for (const x of [l.x + 18, l.x + w - 18]) rope(ctx, [[x, -20], [x, l.y + 2]], 3.5, { core: C.silver });
  stamp(ctx, `hm:dumbwaiter:${w}`, w + 12, 70, 6, 6, l.x, l.y, (c) => {
    shapeCel(c, shape.round(14, 12, w - 28, 46, 6), { fill: tone(3.6), shade: tone(3.1), depth: 6 });
    fill(c, shape.round(34, 24, w - 68, 24, 4), C.charcoal);
    shapeCel(c, shape.oval(w / 2, 36, 4.5), { fill: C.paper, line: LINE.thin });
    board(c, 0, 0, w, 18, { tread: 8 });
  });
}

// Trapdoors: a stretch of floor in two leaves that meet at a seam in the
// middle and hang on black strap hinges at their outer ends. Three states
// that cannot be mistaken, even in a still. Shut: floor, as deep as the
// floorboards and with the same paper tread, over a face a step darker than
// theirs, the straps and the seam telling it from the floor. Trembling,
// through the half beat before it opens (b.tremble, 0..1; until the engine
// gives it, the warning's own ramp): the leaves sag and rattle at the seam,
// dust puffs up out of it and sifts down under it, and the outline flickers
// paper, more of the time as it goes. Open: both leaves hang down into the
// cellar, darkened, with a dashed outline where the floor will be, bolder
// just before they swing shut. They swing on vis, so they snap open and
// shut with the engine's own easing.
const TRAP = {
  h: 30, // drawn as deep as the floor's slab (the platform itself is 22 deep)
  tread: 11,
  seam: 3, // the gap between the two leaves
  pin: 5, // the hinge pin: this far in from a leaf's outer bottom corner
  strap: [44, 8], // the strap hinges' length and depth
  sag: 4, // how far (px) the leaves sag at the seam at full tremble
  rattle: 3.5, // and how far they rattle up and down there
  face: [tone(2.75), tone(2.25)], // a step darker than the floorboards' silver face
};

// One leaf, `len` px long, round its hinge pin at the origin: side 1 hangs
// from its left end, side -1 from its right end.
function leafPath(len, side) {
  const { h, pin } = TRAP;
  return shape.round(side > 0 ? -pin : pin - len, pin - h, len, h, 4);
}

function paintLeaf(ctx, len, side) {
  const { h, tread, pin } = TRAP;
  const [sl, sd] = TRAP.strap;
  const x0 = side > 0 ? -pin : pin - len;
  const y0 = pin - h;
  const p = board(ctx, x0, y0, len, h, { tread, r: 4, face: TRAP.face[0], shade: TRAP.face[1] });
  ctx.save();
  ctx.clip(p);
  // A board joint half way along the face.
  stroke(ctx, [[x0 + len / 2, y0 + tread], [x0 + len / 2, y0 + h]], LINE.detail);
  // The strap: from the outer end along the middle of the face, its inner
  // end a round leaf, two paper rivets.
  const fy = y0 + tread + (h - tread) / 2;
  const outer = side > 0 ? x0 : x0 + len;
  const inner = outer + side * sl;
  fill(ctx, shape.round(Math.min(outer, inner) - 4, fy - sd / 2, sl + 4, sd, 2), C.ink);
  ctx.restore();
  dot(ctx, inner, fy, sd * 0.78);
  for (const u of [0.45, 0.85]) dot(ctx, outer + side * sl * u, fy, 1.7, C.paper);
  // The pin, a silver knuckle.
  shapeCel(ctx, shape.oval(0, 0, 4.3), { fill: C.silver, shade: C.ash, depth: 1.5, line: LINE.small });
}

function leafSprite(len, side) {
  const ox = side > 0 ? TRAP.pin + 6 : len - TRAP.pin + 6;
  const oy = TRAP.h - TRAP.pin + 6;
  const spr = cached(`hm:leaf:${len}:${side}`, len + 12, TRAP.h + 12, (c) => {
    c.translate(ox, oy);
    paintLeaf(c, len, side);
  });
  return [spr, ox, oy];
}

// The top of the nearest floor under a trapdoor (the rehearsal's sub-floor),
// so the open leaves hang behind it instead of through it.
const UNDER = new WeakMap();

function floorUnder(b, g) {
  if (UNDER.has(b)) return UNDER.get(b);
  const list = g?.level?.platforms;
  let y = Infinity;
  for (const p of list ?? []) {
    if (p !== b && p.y > b.y + 8 && p.x < b.x + b.w && p.x + (p.w ?? 0) > b.x) y = Math.min(y, p.y);
  }
  if (list) UNDER.set(b, y);
  return y;
}

function beat(ctx, b, g) {
  const { x, y, w } = b;
  const { h, pin, seam } = TRAP;
  const t = g?.time ?? 0;
  const vis = Math.min(1, Math.max(0, b.vis ?? 1));
  const k = vis > 0.98 ? Math.min(1, Math.max(0, b.tremble ?? b.warn ?? 0)) : 0;
  ctx.save();
  if (vis < 0.98) {
    // Open: where the floor will be, bolder in the quarter beat before it shuts.
    const period = b.period ?? 2;
    const phase = ((((g?.beatCount ?? 0) + (b.offset ?? 0)) % period) + period) % period;
    const soon = !b.solid && period - phase < 0.25;
    ctx.strokeStyle = soon ? C.ink : C.slate;
    ctx.lineWidth = soon ? LINE.small : LINE.detail;
    ctx.lineCap = "round";
    ctx.setLineDash([9, 9]);
    ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
    ctx.setLineDash([]);
    const under = floorUnder(b, g);
    if (under < Infinity) {
      ctx.beginPath();
      ctx.rect(x - 40, y - 80, w + 80, under - y + 80);
      ctx.clip();
    }
  }
  const len = Math.round((w - seam) / 2);
  const open = ((1 - vis) * Math.PI) / 2;
  const sag = (k * TRAP.sag) / len; // radians, so the seam moves the same at any width
  const shake = (k * TRAP.rattle * Math.sin(t * 61)) / len;
  const flicker = k > 0 && Math.sin(t * 60) > 1 - 1.4 * k;
  for (const side of [1, -1]) {
    const [spr, ox, oy] = leafSprite(len, side);
    ctx.save();
    ctx.translate(side > 0 ? x + pin : x + w - pin, y + h - pin);
    ctx.rotate(side > 0 ? open + sag + shake : -(open + sag - shake));
    ctx.drawImage(spr.canvas, -ox, -oy, spr.w, spr.h);
    if (vis < 0.98) fill(ctx, leafPath(len, side), alpha(C.ink, 0.55 * (1 - vis)));
    if (flicker) ink(ctx, leafPath(len, side), 2 + k, C.paper);
    ctx.restore();
  }
  if (k > 0) {
    // Dust: puffs up out of the seam, motes sifting down under it.
    const sx = x + w / 2;
    for (let i = 0; i < 3; i++) {
      const f = (t * 2.3 + i / 3) % 1;
      ctx.globalAlpha = Math.min(1, k * 1.6) * (1 - f);
      shapeCel(ctx, shape.oval(sx + (i - 1) * 10 + (i - 1) * f * 8, y - 3 - f * 18, 3 + f * 3.5), { fill: C.paper, line: LINE.thin });
    }
    for (let i = 0; i < 4; i++) {
      const f = (t * 1.7 + i * 0.25) % 1;
      ctx.globalAlpha = k * (1 - f);
      dot(ctx, sx + (i - 1.5) * 5 + Math.sin(t * 7 + i * 2) * 2, y + h + 3 + f * 44, 3 - f, C.paper);
    }
  }
  ctx.restore();
}

// A bedsheet spook: paper body, floppy sleeves, big ink eyes under angry
// brows and a wailing mouth. Once whistled at, it shrinks and fades to a
// dotted outline with spinning spiral eyes: harmless.
function ghostBody(t, seed) {
  const p = new Path2D();
  p.moveTo(-25, 20);
  p.bezierCurveTo(-30, -8, -20, -38, 0, -38);
  p.bezierCurveTo(20, -38, 30, -8, 25, 20);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const x0 = 25 - (i * 50) / n;
    const x1 = 25 - ((i + 1) * 50) / n;
    const dip = 31 + Math.sin(t * 7 + i * 1.7 + seed) * 4;
    p.quadraticCurveTo((x0 + x1) / 2 + 3, dip, x1, i === n - 1 ? 20 : 24);
  }
  p.closePath();
  p.bounds = [-28, -38, 56, 70];
  p.size = 56;
  return p;
}

function spiral(ctx, x, y, r, a) {
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const ang = a + u * TAU * 1.6;
    const rr = r * u;
    if (i) ctx.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();
}

// A flat floor shadow on o.floorY under each awake ghost, its size and
// darkness telling how high it floats (o.heightClass; without one, its
// height over the floor): LOW, a wide dark pool (jump it); HIGH, a medium
// grey one (slide under it); CEILING, a small pale smudge (it floats over
// the hero: run on). It lies on the floor's paper tread and shrinks a little
// as the ghost bobs up.
const GHOST_SHADOW = { low: [44, 6, 0.72], high: [28, 4.8, 0.42], ceiling: [13, 3.2, 0.2] }; // half width, half height, darkness

function ghostShadow(ctx, o) {
  if (typeof o.floorY !== "number" || o.stun > 0) return;
  const y0 = o.y0 ?? o.cy;
  const up = o.floorY - y0;
  const cls = GHOST_SHADOW[o.heightClass] ? o.heightClass : up < 70 ? "low" : up < 140 ? "high" : "ceiling";
  const [rx, ry, a] = GHOST_SHADOW[cls];
  const k = Math.min(1.15, Math.max(0.85, 1 - (y0 - o.cy) / 120));
  const y = o.floorY + 5; // on the tread, the floor's top
  fill(ctx, shape.oval(o.x, y, rx * k + 7, ry * k + 1), alpha(C.ink, a * 0.4));
  fill(ctx, shape.oval(o.x, y, rx * k, ry * k), alpha(C.ink, a));
}

function ghost(ctx, o, g) {
  const t = g.time;
  const seed = (o.x0 ?? o.x) * 0.01;
  const body = ghostBody(t, seed);
  ghostShadow(ctx, o);
  ctx.save();
  ctx.translate(o.x, o.cy);
  ctx.rotate(Math.sin(t * 2.6 + seed) * 0.06);
  if (o.stun > 0) {
    const k = Math.min(1, o.stun * 4, (2.5 - o.stun) * 8);
    ctx.scale(1 - 0.3 * k, 1 - 0.3 * k);
    ctx.globalAlpha = 1 - 0.42 * k;
    fill(ctx, body, C.silver);
    ctx.strokeStyle = C.slate;
    ctx.lineWidth = LINE.prop;
    ctx.lineCap = "round";
    ctx.setLineDash([0.1, 8]);
    ctx.stroke(body);
    ctx.setLineDash([]);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = LINE.detail;
    for (const s of [-1, 1]) spiral(ctx, s * 9, -13, 7, t * 9 * s);
    stroke(ctx, [[-7, 8], [-3.5, 5], [0, 8], [3.5, 5], [7, 8]], LINE.detail);
    ctx.restore();
    return;
  }
  const sleeves = [-1, 1].map((s) => shape.oval(s * 27, -4 + Math.sin(t * 5 + s + seed) * 4, 9, 14, s * 0.6));
  for (const p of [...sleeves, body]) inkBehind(ctx, p);
  for (const p of sleeves) fill(ctx, p, C.paper);
  cel(ctx, body, { fill: C.paper, shade: C.silver });
  // Angry brows, big eyes with a glint, and a wailing mouth.
  stroke(ctx, [[-17, -27], [-5, -22]], LINE.small);
  stroke(ctx, [[17, -27], [5, -22]], LINE.small);
  for (const s of [-1, 1]) {
    fill(ctx, shape.oval(s * 9, -12, 6, 9), C.ink);
    dot(ctx, s * 9 - 2, -15, 2, C.paper);
  }
  fill(ctx, shape.oval(0, 8, 7, 6 + Math.sin(t * 5 + seed) * 2), C.ink);
  ctx.restore();
}

// A shelf for an upper route: a board hung on two pale cords, each made
// fast to a ring on the board, with a dark shadow band under it. The cords
// are quiet on purpose (the bold iron chain belongs to the bar you duck):
// what holds a shelf up must not look like something in the way.
function shelf(ctx, s) {
  for (const x of [s.x + 18, s.x + s.w - 18]) rope(ctx, [[x, -20], [x, s.y - 13]], 3, { core: C.silver, casing: C.slate });
  stamp(ctx, `hm:shelf:${s.w}`, s.w + 12, 50, 6, 20, s.x, s.y, (c) => {
    for (const x of [18, s.w - 18]) {
      const eye = new Path2D();
      eye.arc(x, -7, 7, 0, TAU);
      eye.moveTo(x + 3.2, -7);
      eye.arc(x, -7, 3.2, 0, TAU, true);
      shapeCel(c, eye, { fill: C.silver, line: LINE.small });
    }
    rect(c, 8, 16, s.w - 16, 10, C.charcoal);
    board(c, 0, 0, s.w, 18, { tread: 8 });
  });
}

// A bar to slide under: a heavy iron-bound beam on a chain, its top gabled
// so it is never mistaken for something to stand on, and a row of paper
// spikes along the bottom whose tips are the bar's bottom edge.
const BAR = { h: 96, teeth: 16, eave: 24 };

function bar(ctx, b, g) {
  const { w } = b;
  const cx = b.x + w / 2;
  // It swells on the beat, taller and a touch narrower; its bottom edge
  // stays exactly at b.y.
  const k = 1 + (g?.beat ?? 0) * 0.05;
  chain(ctx, cx, -20, cx, b.y - (BAR.h + 26) * k);
  ctx.save();
  ctx.translate(cx, b.y);
  ctx.scale(1 / Math.sqrt(k), k);
  stamp(ctx, `hm:bar:${w}`, w + 16, BAR.h + 44, 8, BAR.h + 40, -w / 2, 0, (c) => {
    const ring = new Path2D();
    ring.arc(w / 2, -BAR.h - 16, 8, 0, TAU);
    ring.moveTo(w / 2 + 3.5, -BAR.h - 16);
    ring.arc(w / 2, -BAR.h - 16, 3.5, 0, TAU, true);
    shapeCel(c, ring, { fill: C.silver, line: LINE.small });
    const top = -BAR.h + BAR.eave;
    const mass = shape.poly([[0, top], [w / 2, -BAR.h - 6], [w, top], [w, -BAR.teeth], [0, -BAR.teeth]]);
    cel(c, mass, { fill: C.charcoal, light: C.slate, depth: 10, gap: 5 });
    c.save();
    c.clip(mass);
    rect(c, 0, -BAR.teeth - 14, w, 6, C.ink);
    c.restore();
    for (const x of [12, w / 2, w - 12]) dot(c, x, top + 14, 3.2, C.paper);
    const n = Math.max(3, Math.round(w / 17));
    const tw = w / n;
    for (let i = 0; i < n; i++) shapeCel(c, shape.poly([[i * tw + 1, -BAR.teeth], [(i + 1) * tw - 1, -BAR.teeth], [(i + 0.5) * tw, -2]]), { fill: C.paper, line: LINE.small });
    ink(c, mass, LINE.big);
  });
  ctx.restore();
}

// The boss level's lever, the one thing that holds the Captain off: a
// little steamer trunk (the trunks' paper lid, silver body and dark straps)
// with a long ink handle and a knob. No words: lit only while a whistle
// would pull it right now (s.lit; until the engine gives it, while the hero
// is coming up on it), when the knob turns paper in a bold outline with a
// paper glow round it, throbs on the beat, and two rings of noise pulse
// round it like the train's own whistle. Unlit, the knob is quiet silver.
const LEVER = { w: 58, h: 36, lid: 11, len: 56, knob: 10 };

function paintLeverBase(ctx) {
  const { w, h, lid } = LEVER;
  const body = board(ctx, -w / 2, -h, w, h, { tread: lid, r: 8 });
  ctx.save();
  ctx.clip(body);
  for (const u of [0.2, 0.8]) rect(ctx, -w / 2 + w * u - 3.5, -h + lid, 7, h - lid, C.ink);
  ctx.restore();
  fill(ctx, shape.round(-10, -h + 2.5, 20, 6, 3), C.ink); // the slot the handle comes out of
}

function lever(ctx, s, g) {
  const { x, y } = s;
  const { h, len, knob } = LEVER;
  const a = -0.7 + s.flipped * 1.4;
  const py = y - h + 5.5; // the pivot, down in the slot
  const kx = x + Math.sin(a) * len;
  const ky = py - Math.cos(a) * len;
  stamp(ctx, "hm:lever", LEVER.w + 12, h + 12, LEVER.w / 2 + 6, h + 6, x, y, paintLeverBase);
  stroke(ctx, [[x, py], [kx, ky]], 6);
  shapeCel(ctx, shape.oval(x, py, 6), { fill: C.silver, shade: C.ash, depth: 2.5, line: LINE.small });
  const lit = s.lit ?? (!s.used && !!g?.hero && g.hero.x < x && x - g.hero.x < 500);
  const r = knob * (1 + (lit ? 0.16 * (g?.beat ?? 0) : 0));
  if (!lit) {
    shapeCel(ctx, shape.oval(kx, ky, r), { fill: C.silver, shade: C.ash, depth: 3, line: LINE.small });
    return;
  }
  fill(ctx, shape.oval(kx, ky, r + 6), alpha(C.paper, 0.8));
  shapeCel(ctx, shape.oval(kx, ky, r), { fill: C.paper, shade: C.silver, depth: 3.5, line: LINE.big });
  ctx.save();
  ctx.globalAlpha = 0.55 + 0.45 * Math.sin(g.time * 6);
  ctx.lineCap = "round";
  for (const [w, color] of [[LINE.small + 3, C.ink], [LINE.small, C.paper]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    for (const side of [0, Math.PI]) {
      ctx.moveTo(kx + Math.cos(side - 0.6) * (r + 10), ky + Math.sin(side - 0.6) * (r + 10));
      ctx.arc(kx, ky, r + 10, side - 0.6, side + 0.6);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// A bedspring: a little striped mattress on two fat coils that stand in two
// silver cups let into the floor's tread. The coils are the read: three
// turns each of a 6 px ink wire with a paper glint on every turn (the River
// springboard's coil, two of them side by side), showing for 15 px under the
// mattress at rest. The mattress has a paper top, because you land on it,
// over a band of ticking (charcoal stripes on silver). It gives a little on
// every beat, with a faint pair of arcs flicking out at each end, and it
// squashes down as it throws the hero while the arcs fly out in ink.
const BED = {
  pad: 12, // the mattress's height, outline included
  tread: 5.5, // its paper top
  over: 5, // how far it runs past the footprint at each end
  pin: [2.6, 6], // the ticking's charcoal stripes: width and pitch
  coils: [0.25, 0.75], // where the two coils stand, across the footprint
  turns: 3,
  rx: 11.5, // a coil's half width
  ry: 3, // how far a turn is seen from above
  wire: 6,
  cup: [14.5, 4.5], // a cup's half width and half height
  hole: [10.5, 2.9],
  sink: 6, // the cups' centre below the floor line: they lie in the tread
  drop: 12, // how far the mattress comes down as it fires
  give: 2, // how far it gives on the beat
};

// Local coordinates: the footprint's left end, level with the mattress's top.
function paintMattress(ctx, w) {
  const { over, pad, tread, pin } = BED;
  const p = shape.round(-over, 0, w + over * 2, pad, 5);
  fill(ctx, p, C.paper);
  ctx.save();
  ctx.clip(p);
  rect(ctx, -over, tread, w + over * 2, pad - tread, C.silver);
  ctx.fillStyle = C.charcoal;
  for (let px = -over + pin[1] / 2; px < w + over; px += pin[1]) ctx.fillRect(px - pin[0] / 2, tread, pin[0], pad - tread);
  ctx.restore();
  ink(ctx, p, LINE.small);
}

// The two cups, their centres on y = 0: the collars and their dark holes,
// or (lip) just the near lips that go in front of the coils.
function paintCups(ctx, w, lip) {
  const [cw, ch] = BED.cup;
  const [hw, hh] = BED.hole;
  for (const u of BED.coils) {
    const cx = w * u;
    if (!lip) {
      shapeCel(ctx, shape.oval(cx, 0, cw, ch), { fill: C.silver, shade: C.ash, depth: 2, line: LINE.small });
      fill(ctx, shape.oval(cx, -0.5, hw, hh), C.ink);
      continue;
    }
    const front = new Path2D();
    front.ellipse(cx, 0, cw, ch, 0, 0, Math.PI);
    front.ellipse(cx, -0.5, hw, hh, 0, Math.PI, 0, true);
    front.closePath();
    fill(ctx, front, C.silver);
    const rim = new Path2D();
    rim.ellipse(cx, 0, cw, ch, 0, 0.05, Math.PI - 0.05);
    ink(ctx, rim, LINE.small);
    const edge = new Path2D();
    edge.ellipse(cx, -0.5, hw, hh, 0, 0.12, Math.PI - 0.12);
    ink(ctx, edge, LINE.thin);
  }
}

// One coil from just under the mattress (y0) down into its cup (y1): a helix
// seen from a little above, its near half a fat ink wire with a paper glint
// on the upper left of each turn, its far half a thin ash line.
function bedCoil(ctx, cx, y0, y1) {
  const { rx, ry, turns, wire } = BED;
  const pitch = Math.max(0, y1 - y0 - ry * 2) / turns;
  const steps = turns * 24;
  const at = (i) => {
    const a = (i / 24) * TAU - Math.PI / 2; // i / 24 turns from the top
    return [cx - Math.cos(a) * rx, y0 + ry + (i / 24) * pitch + Math.sin(a) * ry, Math.sin(a) > 0];
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const near of [false, true]) {
    ctx.strokeStyle = near ? C.ink : C.ash;
    ctx.lineWidth = near ? wire : LINE.small;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= steps; i++) {
      const [px, py, front] = at(i);
      if (front === near) {
        if (!pen) ctx.moveTo(...at(Math.max(0, i - 1)));
        ctx.lineTo(px, py);
        pen = true;
      } else {
        if (pen) ctx.lineTo(px, py); // on to where the wire turns away
        pen = false;
      }
    }
    ctx.stroke();
  }
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let t = 0; t < turns; t++) {
    for (let i = 6; i <= 11; i++) {
      const [px, py] = at(t * 24 + i);
      if (i === 6) ctx.moveTo(px - 0.4, py - wire * 0.2);
      else ctx.lineTo(px - 0.4, py - wire * 0.2);
    }
  }
  ctx.stroke();
  ctx.restore();
}

// Two short arcs at each end of the mattress, `out` px further out than
// their resting radii, at opacity `a`.
function boing(ctx, x, w, top, out, a) {
  const cy = top + BED.pad / 2;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.small;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const ex = (side < 0 ? x - BED.over : x + w + BED.over) - side * 6;
    const ang = side < 0 ? Math.PI : 0;
    for (const r of [9, 17]) {
      ctx.moveTo(ex + Math.cos(ang - 0.55) * (r + out), cy + Math.sin(ang - 0.55) * (r + out));
      ctx.arc(ex, cy, r + out, ang - 0.55, ang + 0.55);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function spring(ctx, s, g) {
  const { x, w } = s;
  const base = s.base ?? s.y + (s.h ?? 24);
  const k = s.squish ?? 0; // 1 as it fires, back to 0 a fifth of a second later
  const beat = g?.beat ?? 0;
  const top = s.y + k * BED.drop + beat * BED.give;
  const sy = base + BED.sink;
  const ch = BED.cup[1];
  stamp(ctx, `hm:bedcups:${w}`, w + 8, ch * 2 + 8, 4, ch + 4, x, sy, (c) => paintCups(c, w, false));
  for (const u of BED.coils) bedCoil(ctx, x + w * u, top + BED.pad - 3, sy + 2);
  stamp(ctx, `hm:bedlips:${w}`, w + 8, ch * 2 + 8, 4, ch + 4, x, sy, (c) => paintCups(c, w, true));
  stamp(ctx, `hm:bedpad:${w}`, w + BED.over * 2 + 8, BED.pad + 8, BED.over + 4, 4, x, top, (c) => paintMattress(c, w));
  if (k > 0) boing(ctx, x, w, top, (1 - k) * 8, 1);
  else if (beat > 0.05) boing(ctx, x, w, top, (1 - beat) * 4, beat * 0.7);
}

// A balloon to bounce off, the Pier's in the manor's mourning: a paper body
// with one shine and a bold string, leaning from side to side and squashing
// on the beat, a black bow tied at its knot. Painted with its knot 36 px
// below the origin.
function paintBalloon(ctx) {
  const body = new Path2D();
  body.moveTo(0, 33);
  body.bezierCurveTo(-13, 27, -28, 12, -28, -4);
  body.bezierCurveTo(-28, -21, -15, -31, 0, -31);
  body.bezierCurveTo(15, -31, 28, -21, 28, -4);
  body.bezierCurveTo(28, 12, 13, 27, 0, 33);
  body.closePath();
  body.bounds = [-28, -31, 56, 64];
  body.size = 56;
  shapeCel(ctx, body, { fill: C.paper, shade: C.silver, depth: 9 });
  // The shine: a short arc inside the lit edge.
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.small;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, -2, 18.5, Math.PI * 1.08, Math.PI * 1.36);
  ctx.stroke();
  // The bow: two round loops and a knot, all ink.
  for (const s of [-1, 1]) fill(ctx, shape.oval(s * 7.5, 37, 7, 4.6, s * 0.3), C.ink);
  fill(ctx, shape.oval(0, 37, 4, 4.5), C.ink);
  for (const s of [-1, 1]) dot(ctx, s * 7.8, 36.2, 1.6, C.slate);
}

function balloon(ctx, b, g) {
  const cx = b.x + b.w / 2;
  const cy = b.y + 30;
  const lean = Math.sin((g?.time ?? 0) * 2.3 + (b.seed ?? 0)) * 0.1;
  const k = 1 + (g?.beat ?? 0) * 0.05;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.small;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy + 40);
  ctx.bezierCurveTo(cx - 9 - lean * 70, cy + 56, cx + 9 - lean * 40, cy + 72, cx - lean * 90, cy + 90);
  ctx.stroke();
  ctx.save();
  ctx.translate(cx, cy + 36);
  ctx.rotate(lean);
  ctx.scale(k, 1 / k);
  stamp(ctx, "hm:balloon", 76, 90, 38, 38, 0, -36, paintBalloon);
  ctx.restore();
}

// ---------------------------------------------------------------- dressing

// The quiet finish for dressing (the docks' finish: see entities/deco.js).
// The hero's cap and body pass in front of these every few seconds, so
// they are never as strong as he is: a 3 px charcoal line, mid-grey wood,
// silver trim, slate for the darkest mass, and nothing dark at the height
// of his head.
const QUIET = { line: LINE.small, ink: C.charcoal, wood: tone(3.5), woodShade: tone(2.9), trim: C.silver, trimShade: tone(3.3), dark: C.slate };

function quietParts(ctx, parts) {
  for (const [p] of parts) inkBehind(ctx, p, QUIET.line, QUIET.ink);
  for (const [p, wood] of parts) cel(ctx, p, { fill: wood ? QUIET.wood : QUIET.trim, shade: wood ? QUIET.woodShade : QUIET.trimShade, depth: 4 });
}

// A standing candelabra: a domed foot, a stem with a knop, two arms and
// three candles. Painted with its foot at the origin.
const BRANCHES = [[-32, -126], [0, -138], [32, -126]]; // flame bases

function paintCandelabra(ctx) {
  const foot = new Path2D();
  foot.moveTo(-26, 0);
  foot.quadraticCurveTo(-24, -16, -6, -18);
  foot.lineTo(6, -18);
  foot.quadraticCurveTo(24, -16, 26, 0);
  foot.closePath();
  foot.size = 18;
  const arms = new Path2D();
  for (const s of [-1, 1]) {
    arms.moveTo(0, -92);
    arms.quadraticCurveTo(s * 32, -92, s * 32, -106);
  }
  ctx.lineCap = "round";
  ctx.strokeStyle = QUIET.ink;
  ctx.lineWidth = 6 + QUIET.line * 2;
  ctx.stroke(arms);
  quietParts(ctx, [
    [foot, true],
    [shape.rect(-4, -116, 8, 100), true],
    [shape.oval(0, -62, 8, 6), true],
    ...BRANCHES.map(([x, y]) => [shape.oval(x, y + 20, 10, 4), true]),
  ]);
  ctx.strokeStyle = QUIET.wood;
  ctx.lineWidth = 6;
  ctx.stroke(arms);
  for (const [x, y] of BRANCHES) shapeCel(ctx, shape.round(x - 5, y, 10, 18, 2), { fill: QUIET.trim, shade: QUIET.trimShade, depth: 3, line: QUIET.line, outline: QUIET.ink });
}

function decoCandelabra(ctx, d, g) {
  for (const [x, y] of BRANCHES) glow(ctx, d.x + x, d.y + y - 7, 30);
  stamp(ctx, "hm:candelabra", 96, 154, 48, 148, d.x, d.y, paintCandelabra);
  for (const [x, y] of BRANCHES) flame(ctx, d.x + x, d.y + y, g.time, QUIET.ink);
}

// A suit of armour on a plinth: one silhouette, its plates told apart by a
// few detail lines, a plume on the helm. Painted with its feet at the origin.
function paintArmor(ctx) {
  fill(ctx, shape.lobes([[6, -186, 8, 6], [15, -189, 8, 6], [23, -183, 7, 6]]), QUIET.ink);
  fill(ctx, shape.lobes([[6, -186, 6, 4], [15, -189, 6, 4], [23, -183, 5, 4]]), QUIET.trimShade);
  const torso = shape.smooth([[-25, -150], [25, -150], [23, -112], [14, -94], [-14, -94], [-23, -112]]);
  const parts = [
    [shape.round(-36, -12, 72, 12, 3), true], // plinth
    [shape.round(-19, -96, 15, 84, 6)],
    [shape.round(4, -96, 15, 84, 6)],
    [shape.oval(-15, -14, 12, 6)],
    [shape.oval(15, -14, 12, 6)],
    [shape.round(-33, -140, 12, 50, 6)],
    [shape.round(21, -140, 12, 50, 6)],
    [shape.oval(-27, -88, 7, 8)],
    [shape.oval(27, -88, 7, 8)],
    [torso],
    [shape.round(-24, -104, 48, 15, 5)], // tassets
    [shape.oval(-26, -146, 13, 10)],
    [shape.oval(26, -146, 13, 10)],
    [shape.round(-15, -186, 30, 38, 13)], // helm
  ];
  quietParts(ctx, parts);
  rect(ctx, -11, -172, 22, 4, QUIET.dark);
  stroke(ctx, [[0, -146], [0, -108]], LINE.detail, QUIET.ink);
  stroke(ctx, [[-18, -163], [18, -163]], LINE.detail, QUIET.ink);
}

function decoArmor(ctx, d) {
  stamp(ctx, "hm:armor", 100, 210, 50, 204, d.x, d.y, paintArmor);
}

// A grandfather clock whose pendulum swings on the beat. Painted with its
// foot at the origin.
const CLOCK = { face: -232, window: [-13, -186, 26, 112] };

function paintClock(ctx) {
  const hood = new Path2D();
  hood.moveTo(-32, -196);
  hood.lineTo(-32, -258);
  hood.quadraticCurveTo(0, -296, 32, -258);
  hood.lineTo(32, -196);
  hood.closePath();
  hood.size = 60;
  quietParts(ctx, [
    [shape.round(-31, -54, 62, 54, 4), true],
    [shape.rect(-23, -200, 46, 150), true],
    [hood, true],
  ]);
  shapeCel(ctx, shape.oval(0, CLOCK.face, 20), { fill: QUIET.trim, shade: QUIET.trimShade, depth: 4, line: QUIET.line, outline: QUIET.ink });
  stroke(ctx, [[0, CLOCK.face], [0, CLOCK.face - 13]], LINE.detail, QUIET.ink);
  stroke(ctx, [[0, CLOCK.face], [9, CLOCK.face + 4]], LINE.detail, QUIET.ink);
  const [wx, wy, ww, wh] = CLOCK.window;
  shapeCel(ctx, shape.round(wx, wy, ww, wh, 10), { fill: tone(3.05), line: LINE.thin, outline: QUIET.ink });
}

function decoClock(ctx, d, g) {
  stamp(ctx, "hm:clock", 80, 306, 40, 300, d.x, d.y, paintClock);
  // The pendulum swings on the beat, inside its window.
  const a = Math.sin((g.beatPhase ?? 0) * Math.PI) * 0.22 * (Math.floor(g.beatCount ?? 0) % 2 ? 1 : -1);
  const [wx, wy, ww, wh] = CLOCK.window;
  ctx.save();
  ctx.clip(shape.round(d.x + wx + 1, d.y + wy + 1, ww - 2, wh - 2, 9));
  ctx.translate(d.x, d.y + wy + 4);
  ctx.rotate(a);
  stroke(ctx, [[0, 0], [0, 84]], LINE.thin, QUIET.ink);
  shapeCel(ctx, shape.oval(0, 88, 9), { fill: QUIET.trim, shade: QUIET.trimShade, depth: 3, line: LINE.thin, outline: QUIET.ink });
  ctx.restore();
}

// A jack-o'-lantern on the floor, its carved face lit from inside. Dressing,
// so in the quiet finish: a charcoal line, a slate stem, and a face carved
// in a pale tone rather than paper, so it never reads as a critter.
function paintPumpkin(ctx) {
  stroke(ctx, [[0, -40], [3, -50], [9, -53]], 7, QUIET.ink);
  stroke(ctx, [[0, -40], [3, -50], [9, -53]], 3, QUIET.dark);
  shapeCel(ctx, shape.lobes([[-14, -20, 15, 20], [14, -20, 15, 20], [0, -21, 17, 21]]), { fill: tone(3.45), shade: tone(2.95), line: QUIET.line, outline: QUIET.ink });
  stroke(ctx, [[0, -37], [0, -5]], LINE.thin, tone(2.95));
  const lit = tone(4.3);
  for (const s of [-1, 1]) fill(ctx, shape.poly([[s * 13, -29], [s * 4, -22], [s * 16, -20]]), lit);
  fill(ctx, shape.poly([[-14, -14], [-7, -9], [0, -13], [7, -9], [14, -14], [8, -5], [0, -3], [-8, -5]]), lit);
}

function decoPumpkin(ctx, d, g) {
  glow(ctx, d.x, d.y - 18, 24 + Math.sin(g.time * 11 + d.x) * 2);
  stamp(ctx, "hm:pumpkin", 76, 66, 38, 60, d.x, d.y, paintPumpkin);
}

// An armchair under a dust sheet: one soft lumpy silhouette with two folds
// and its feet peeping out. Painted with its foot line at the origin.
function paintArmchair(ctx, flip) {
  if (flip) ctx.scale(-1, 1);
  for (const x of [-46, 46]) rect(ctx, x - 4, -9, 8, 9, QUIET.dark);
  // Back, then the two arms, then the sheet falling to the floor in folds.
  const sheet = new Path2D();
  sheet.moveTo(-62, -6);
  sheet.bezierCurveTo(-66, -30, -66, -58, -50, -62);
  sheet.bezierCurveTo(-42, -64, -36, -60, -34, -56);
  sheet.bezierCurveTo(-38, -92, -28, -106, 0, -106);
  sheet.bezierCurveTo(28, -106, 38, -92, 34, -56);
  sheet.bezierCurveTo(36, -60, 42, -64, 50, -62);
  sheet.bezierCurveTo(66, -58, 66, -30, 62, -6);
  sheet.quadraticCurveTo(52, -12, 40, -5);
  sheet.quadraticCurveTo(28, -11, 14, -5);
  sheet.quadraticCurveTo(0, -11, -14, -5);
  sheet.quadraticCurveTo(-28, -11, -40, -5);
  sheet.quadraticCurveTo(-52, -12, -62, -6);
  sheet.closePath();
  sheet.size = 70;
  shapeCel(ctx, sheet, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 7, line: QUIET.line, outline: QUIET.ink });
  // The seat's edge and two folds.
  stroke(ctx, [[-34, -54], [-20, -48], [20, -48], [34, -54]], LINE.detail, QUIET.ink);
  stroke(ctx, [[-48, -44], [-44, -24], [-48, -8]], LINE.detail, QUIET.trimShade);
  stroke(ctx, [[10, -44], [6, -26], [10, -8]], LINE.detail, QUIET.trimShade);
}

function decoArmchair(ctx, d) {
  stamp(ctx, `hm:armchair:${!!d.flip}`, 140, 116, 70, 110, d.x + 70, d.y, (c) => paintArmchair(c, d.flip));
}

// The way out: a pointed stone doorway with one leaf swung open on the
// daylight outside, and a lamp on a bracket. Painted with the doorway's
// left foot at the origin, in a 300 px wide spot.
function paintDoor(ctx) {
  const frame = archPath(64, -266, 172, 0);
  shapeCel(ctx, frame, { fill: C.silver, shade: C.ash, depth: 8 });
  const open = archPath(90, -238, 120, 0);
  fill(ctx, open, C.paper);
  ink(ctx, open);
  // The keystone.
  shapeCel(ctx, shape.poly([[140, -274], [160, -274], [156, -250], [144, -250]]), { fill: C.paper, line: LINE.small });
  // The leaf, swung open toward us on its hinges at the right.
  const leaf = shape.poly([[210, 4], [210, -200], [218, -224], [250, -206], [250, 14]]);
  shapeCel(ctx, leaf, { fill: tone(3.45), shade: tone(3.05), depth: 6 });
  for (const y of [-170, -40]) stroke(ctx, [[214, y], [246, y + 5]], 5);
  shapeCel(ctx, shape.oval(240, -98, 4.5), { fill: C.paper, line: LINE.small });
  // The lamp bracket.
  stroke(ctx, [[236, -176], [272, -176], [272, -166]], LINE.prop);
  shapeCel(ctx, shape.round(261, -164, 22, 30, 5), { fill: C.paper, shade: C.silver, depth: 4, line: LINE.small });
  fill(ctx, shape.poly([[257, -160], [262, -172], [282, -172], [287, -160]]), C.ink);
}

function decoDoor(ctx, d, g) {
  glow(ctx, d.x + 272, d.y - 150, 56);
  stamp(ctx, "hm:door", 300, 300, 10, 284, d.x, d.y, paintDoor);
  flame(ctx, d.x + 272, d.y - 140, g.time, C.ink, 0.6);
}

// The bat. Perched on the edge of a ledge it is asleep: a tall slate
// cocoon of folded wings with a pale face, two small round ears and shut
// eyes, in the playfield finish (a 3 px ink line) but sharing nothing with
// the critter, the round ink ball on feet with pointed ears and paper eyes
// that hurts to touch: no ink mass, no paper, no fangs. Once it has
// taken off (fly = seconds in the air) it belongs to the backdrop: a flat
// silhouette in pale tones with no line, painted flying centred on
// (x + gx, y - 24 + gy) and within 48 px of it. The game makes it recede
// and fade (drawAirborne in entities/deco.js): no fade or scale in here.
const BAT_AIR = { body: C.ash, far: tone(3.4) };

function batWing(ctx, s, f, color) {
  ctx.beginPath();
  ctx.moveTo(s * 4, -3);
  ctx.quadraticCurveTo(s * 14, -9 - f, s * 28, -6 - f * 1.4);
  ctx.quadraticCurveTo(s * 24, 0 - f * 0.6, s * 26, 5 - f * 0.4);
  ctx.quadraticCurveTo(s * 20, 2, s * 17, 7);
  ctx.quadraticCurveTo(s * 12, 3, s * 8, 8);
  ctx.quadraticCurveTo(s * 6, 3, s * 3, 4);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function bat(ctx, x, y, t, fly, gx = 0, gy = 0) {
  ctx.save();
  if (fly) {
    const f = Math.sin(fly * 22) * 10;
    ctx.translate(x + gx, y - 24 + gy);
    batWing(ctx, -1, f * 0.8, BAT_AIR.far);
    ctx.fillStyle = BAT_AIR.body;
    ctx.beginPath();
    ctx.ellipse(0, 1, 6, 8, 0, 0, TAU);
    ctx.moveTo(-5, -5);
    ctx.lineTo(-6, -13);
    ctx.lineTo(-1, -7);
    ctx.lineTo(1, -7);
    ctx.lineTo(6, -13);
    ctx.lineTo(5, -5);
    ctx.fill();
    batWing(ctx, 1, f, BAT_AIR.body);
    ctx.restore();
    return;
  }
  // Asleep on the ledge, its feet on the floor at y + 26, breathing.
  ctx.translate(x, y + 26 + Math.sin(t * 2 + x) * 1);
  ctx.rotate(Math.sin(t * 1.3 + x) * 0.04);
  stamp(ctx, "hm:bat:asleep", 40, 62, 20, 54, 0, 0, paintBatAsleep);
  ctx.restore();
}

const BAT_REST = { wing: tone(2.3), shade: tone(1.8), face: tone(3.3), fold: C.charcoal };

// Painted with its feet at the origin: about 26 x 42 px, taller than wide.
// The wings wrap it from its feet up to two little hooked wrists either
// side of its head; the head peeps out over them, ears up, eyes shut.
function paintBatAsleep(ctx) {
  const wings = new Path2D();
  wings.moveTo(-11.5, -31);
  wings.quadraticCurveTo(-6, -23.5, 0, -22.5);
  wings.quadraticCurveTo(6, -23.5, 11.5, -31);
  wings.bezierCurveTo(13.5, -19, 8, -6, 2, 0);
  wings.lineTo(-2, 0);
  wings.bezierCurveTo(-8, -6, -13.5, -19, -11.5, -31);
  wings.closePath();
  wings.bounds = [-13, -31, 26, 31];
  wings.size = 26;
  const head = shape.oval(0, -29.5, 7.5, 7);
  const ears = [-1, 1].map((s) => shape.poly([[s * 2, -34], [s * 5.2, -40], [s * 7.2, -31.5]]));
  const claws = [-1, 1].map((s) => [[s * 11.5, -30], [s * 13, -34.5], [s * 10.5, -36.5]]);
  for (const c of claws) stroke(ctx, c, LINE.thin + LINE.small * 2);
  for (const p of [...ears, head, wings]) inkBehind(ctx, p, LINE.small);
  for (const c of claws) stroke(ctx, c, LINE.thin, BAT_REST.shade);
  for (const p of [...ears, head]) fill(ctx, p, BAT_REST.wing);
  cel(ctx, wings, { fill: BAT_REST.wing, shade: BAT_REST.shade, depth: 4 });
  // The wings' edge wrapped up under its chin.
  stroke(ctx, [[-10.5, -29.5], [-5.5, -24.2], [0, -23.2], [5.5, -24.2], [10.5, -29.5]], LINE.detail, C.ink);
  // A pale face, eyes shut, a dot of a nose.
  fill(ctx, shape.oval(0, -30.5, 5.6, 4.6), BAT_REST.face);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.thin;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(s * 2.9 + 1.9 * Math.cos(0.4), -31.6 + 1.9 * Math.sin(0.4));
    ctx.arc(s * 2.9, -31.6, 1.9, 0.4, Math.PI - 0.4);
  }
  ctx.stroke();
  dot(ctx, 0, -28.2, 1.2, BAT_REST.fold);
  // Where the two wings lap over each other.
  stroke(ctx, [[1, -22], [-1, -13], [0.5, -4]], LINE.detail, BAT_REST.fold);
}

function decoBat(ctx, d, g) {
  bat(ctx, d.x, d.y, g.time, d.fly, d.gx, d.gy);
}

// ---------------------------------------------------------------- the Captain's phantom train

// Train coordinates, like every chaser's: x = 0 at the front, y = 0 at the
// waterline, so the ledges the hero runs on are at y = -80. Nothing of the
// engine rises over that line in the last 30 px before x = 0 (the
// cowcatcher slopes away under it), and the last 140 px are pale and plain (a
// silver smokebox with nothing on top, the cowcatcher), so the train never
// hides his footing or swallows his black head and white cap when the
// Captain is close: at meter 95 his head is in front of the smokebox's empty
// top, and the stack and the lamp stay well behind him.
//
// A round cartoon engine: one fat slate boiler that swells toward its steam
// dome and ends in a silver smokebox with a round nose, a small headlamp on a
// stand in front of the black balloon stack that pumps on the beat, two round
// domes, and a silver cab with the Captain glaring out of it. Boiler, domes
// and smokebox are outlined as one silhouette, their parts told apart by
// single detail lines.
const LOCO = {
  wheels: [[-292, 36], [-200, 36], [-112, 24]], // x, radius; they run on y = -2
  stack: [-210, -204, -322], // centre line, foot (inside the boiler), top of the crown
  lamp: [-162, -248, 17], // the headlamp on its stand in front of the stack: centre and radius (its light starts at the centre)
  domes: [[-294, -224, 24, 23], [-256, -222, 15, 14]], // centre and radii: the steam dome, then the sand dome
  whistle: [-294, -270], // where the toot comes from: on top of the steam dome
  window: [-450, -292, 100, 86], // the cab window: x, y, w, h (its sill at y + h)
};
const BOILER = [tone(2.3), tone(1.7)]; // body, belly shadow
const NOSE = { x: -98, cy: -158, rx: 46, ry: 58 }; // the smokebox's round nose: a half oval
const BOX = -140; // where the smokebox starts
const SMOKE = tone(4.75); // one pale tone for the whole plume

function tagged(p, x, y, w, h) {
  p.bounds = [x, y, w, h];
  p.size = Math.min(w, h);
  return p;
}

// The half oval of the nose, from its top to its bottom.
function noseTo(p) {
  const { x, cy, rx, ry } = NOSE;
  const k = 0.5523;
  p.bezierCurveTo(x + rx * k, cy - ry, x + rx, cy - ry * k, x + rx, cy);
  p.bezierCurveTo(x + rx, cy + ry * k, x + rx * k, cy + ry, x, cy + ry);
}

// Boiler and smokebox as one fat capsule. Its back end is hidden in the cab.
function boilerPath() {
  const p = new Path2D();
  p.moveTo(-344, -100);
  p.lineTo(-344, -207);
  p.bezierCurveTo(-316, -214, -290, -222, -258, -222);
  p.bezierCurveTo(-226, -222, -196, -216, -160, -216);
  p.lineTo(NOSE.x, -216);
  noseTo(p);
  p.closePath();
  return tagged(p, -344, -222, NOSE.x + NOSE.rx + 344, 122);
}

function smokeboxPath() {
  const p = new Path2D();
  p.moveTo(BOX, -216);
  p.lineTo(NOSE.x, -216);
  noseTo(p);
  p.lineTo(BOX, -100);
  p.closePath();
  return tagged(p, BOX, -216, NOSE.x + NOSE.rx - BOX, 116);
}

// The balloon stack, painted with its foot at the origin: a black funnel
// that flares wide toward the top under a low round cap, with a sheen down
// its lit side, a paper band at its foot and a paper rim under the cap.
function stackPath() {
  const p = new Path2D();
  p.moveTo(-12, 0);
  p.lineTo(-12, -40);
  p.bezierCurveTo(-13, -62, -27, -76, -33, -96);
  p.lineTo(-34, -103);
  p.bezierCurveTo(-30, -114, -17, -119, 0, -119);
  p.bezierCurveTo(17, -119, 30, -114, 34, -103);
  p.lineTo(33, -96);
  p.bezierCurveTo(27, -76, 13, -62, 12, -40);
  p.lineTo(12, 0);
  p.closePath();
  return tagged(p, -34, -119, 68, 119);
}

function paintStack(ctx) {
  const p = stackPath();
  fill(ctx, p, C.ink);
  ctx.save();
  ctx.clip(p);
  stroke(ctx, [[-6, -16], [-6, -44], [-14, -68], [-23, -90]], 5, C.slate);
  rect(ctx, -40, -32, 80, 7, C.paper);
  rect(ctx, -40, -102, 80, 7, C.paper);
  ctx.restore();
  ink(ctx, p, LINE.big);
}

function paintLoco(ctx) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const boiler = boilerPath();
  const box = smokeboxPath();
  const domes = LOCO.domes.map(([x, y, rx, ry]) => shape.oval(x, y, rx, ry));
  const [lx, ly, lr] = LOCO.lamp;
  // The whistle, behind the steam dome.
  const [wx, wy] = LOCO.whistle;
  shapeCel(ctx, shape.round(wx - 3, wy + 8, 6, 28, 2), { fill: C.silver, line: LINE.small });
  shapeCel(ctx, shape.round(wx - 6, wy - 8, 12, 18, 4), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  // One outline round boiler and domes, then the fills.
  for (const p of [...domes, boiler]) inkBehind(ctx, p, LINE.big);
  for (const d of domes) cel(ctx, d, { fill: BOILER[0], shade: BOILER[1], light: C.silver, depth: 6, line: 0 });
  cel(ctx, boiler, { fill: BOILER[0], shade: BOILER[1], depth: 15 });
  cel(ctx, box, { fill: C.silver, shade: C.ash, depth: 13 });
  // The domes sit on the boiler: one line where they meet it.
  for (const d of domes) {
    ctx.save();
    ctx.clip(d);
    ink(ctx, boiler, LINE.detail);
    ctx.restore();
  }
  // A highlight along the boiler's top, two bands, and the smokebox's seam.
  ctx.save();
  ctx.clip(boiler);
  ctx.beginPath();
  ctx.rect(-400, -300, 400 + BOX, 300);
  ctx.clip();
  for (const x of [-234, -182]) rect(ctx, x - 1.7, -230, 3.4, 140, C.paper);
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-322, -197);
  ctx.quadraticCurveTo(-262, -214, -196, -205);
  ctx.stroke();
  ctx.restore();
  stroke(ctx, [[BOX, -216], [BOX, -100]], LINE.detail);
  // The headlamp on a short stand in front of the stack, a long way back
  // from the nose: when the Captain is close the hero's cap is in front of
  // the pale smokebox, with nothing round, bright or dark near it. A silver
  // bezel in one 3 px line round a paper lens.
  shapeCel(ctx, shape.round(lx - 7, ly + lr - 5, 14, -215 - (ly + lr - 5), 3), { fill: C.silver, shade: C.ash, depth: 3, line: LINE.small });
  const lamp = shape.oval(lx, ly, lr);
  cel(ctx, lamp, { fill: C.silver, shade: C.ash, depth: 4 });
  ink(ctx, lamp, LINE.small);
  cel(ctx, shape.oval(lx + 1.5, ly, lr - 6.5), { fill: C.paper, shade: C.silver, depth: 3 });
  // Running board, buffer beam and cowcatcher, sloping away under the
  // ledge line.
  shapeCel(ctx, shape.round(-482, -104, 416, 18, 6), { fill: C.charcoal, light: C.slate, depth: 4, gap: 2 });
  shapeCel(ctx, shape.round(-74, -112, 26, 30, 5), { fill: C.silver, shade: C.ash, depth: 4 });
  const pilot = shape.poly([[-70, -84], [-46, -84], [2, -6], [-70, -6]]);
  cel(ctx, pilot, { fill: C.silver, shade: C.ash, depth: 6 });
  ctx.save();
  ctx.clip(pilot);
  for (const x of [-52, -30, -8]) stroke(ctx, [[x - 30, -84], [x + 18, -6]], LINE.small);
  ctx.restore();
  ink(ctx, pilot);
  // The cab, in front of the boiler's back end, under an arched roof.
  const cab = shape.round(-470, -318, 146, 236, 6);
  cel(ctx, cab, { fill: C.silver, shade: C.ash, depth: 10 });
  const [cx, cy, cw, ch] = LOCO.window;
  fill(ctx, shape.round(cx, cy, cw, ch, 8), C.paper);
  ink(ctx, cab, LINE.big);
  stroke(ctx, [[-466, -150], [-328, -150]], LINE.detail);
  const roof = new Path2D();
  roof.moveTo(-488, -310);
  roof.lineTo(-488, -322);
  roof.quadraticCurveTo(-397, -352, -306, -322);
  roof.lineTo(-306, -310);
  roof.closePath();
  shapeCel(ctx, tagged(roof, -488, -337, 182, 27), { fill: C.charcoal, light: C.slate, depth: 4, gap: 2 });
}

function locoWheel(ctx, x, r, spin) {
  const y = -2 - r;
  dot(ctx, x, y, r + 2);
  dot(ctx, x, y, r - 4, C.silver);
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = LINE.small;
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = spin + (k * Math.PI) / 3;
    ctx.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4));
    ctx.lineTo(x - Math.cos(a) * (r - 4), y - Math.sin(a) * (r - 4));
  }
  ctx.stroke();
  dot(ctx, x, y, r * 0.24);
  dot(ctx, x, y, r * 0.1, C.paper);
}

// The headlamp's light, thrown far ahead along the wall. It is part of the
// backdrop (see drawBackground), so it lights the wall and never veils a
// note, a ghost or a critter. One cached sprite: brightest at the lens,
// fading out toward a rounded far end.
const BEAM = { len: 440, r0: 16, r1: 100 };

function beam(ctx, x, y, t) {
  const { len, r0, r1 } = BEAM;
  const spr = cached("hm:beam", len + 4, r1 * 2 + 4, (c) => {
    c.translate(0, r1 + 2);
    const grad = c.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0, alpha(C.paper, 0.22));
    grad.addColorStop(0.5, alpha(C.paper, 0.1));
    grad.addColorStop(1, alpha(C.paper, 0));
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(0, -r0);
    c.lineTo(len - r1 * 0.55, -r1);
    c.ellipse(len - r1 * 0.55, 0, r1 * 0.55, r1, 0, -Math.PI / 2, Math.PI / 2);
    c.lineTo(0, r0);
    c.closePath();
    c.fill();
  });
  ctx.save();
  ctx.globalAlpha = 0.9 + Math.sin(t * 7) * 0.1;
  ctx.drawImage(spr.canvas, x, y - r1 - 2, len + 4, r1 * 2 + 4);
  ctx.restore();
}

// The front end of the rail, fading out over RAIL_TIP px.
const RAIL_TIP = 110;

function paintRailTip(ctx) {
  for (const [y, h, color] of [[0, 6, C.slate], [0, 2, C.ash]]) {
    const grad = ctx.createLinearGradient(0, 0, RAIL_TIP, 0);
    grad.addColorStop(0, color);
    grad.addColorStop(1, alpha(color, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, RAIL_TIP, h);
  }
}

class GhostTrain extends Chaser {
  smokeOrigins() {
    return [[LOCO.stack[0], LOCO.stack[2]]];
  }

  smokeColor() {
    return SMOKE;
  }

  // The ghostly plume (a soft slate outline instead of the ink one) is
  // drawn with the backdrop, in drawBackground; the rest is Chaser.draw as
  // it stands.
  draw(ctx, g) {
    ctx.save();
    ctx.translate(this.bow, CONFIG.waterY + Math.sin(g.time * 9) * 1.5);
    this.paint(ctx, g);
    ctx.restore();
  }

  paint(ctx, g) {
    const t = g.time;
    // The rail it rides through the dark: solid under the wheels, and ahead
    // of the cowcatcher thinning away into the dark.
    const off = ((((g.camX ?? 0) + this.bow) % 64) + 64) % 64;
    for (let x = 40 - off; x > -this.bow - 80; x -= 64) if (x < -40) rect(ctx, x - 16, 3, 32, 8, C.charcoal);
    rect(ctx, -this.bow - 80, -2, this.bow + 40, 6, C.slate);
    rect(ctx, -this.bow - 80, -2, this.bow + 40, 2, C.ash);
    stamp(ctx, "hm:railtip", RAIL_TIP + 4, 10, 2, 4, -40, -2, paintRailTip);
    // Wisps of mist streaming back from the wheels.
    for (let i = 0; i < 6; i++) {
      const k = (t * 1.6 + i / 6) % 1;
      dot(ctx, -120 - k * 340 - (i % 2) * 60, -12 - (i % 3) * 10 - k * 14, 18 + k * 16, alpha(C.paper, 0.22 * (1 - k)));
    }
    // The stack pumps on the beat, behind the boiler.
    const [sx, sy] = LOCO.stack;
    const beat = g.beat ?? 0;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(1 - beat * 0.04, 1 + beat * 0.06);
    stamp(ctx, "hm:stack", 88, 138, 44, 130, 0, 0, paintStack);
    ctx.restore();
    stamp(ctx, "hm:loco", 524, 368, 498, 358, 0, 0, paintLoco);
    // The Captain in the cab window, seen over its sill.
    const [wx, wy, ww, wh] = LOCO.window;
    ctx.save();
    ctx.beginPath();
    ctx.rect(wx, wy, ww, wh);
    ctx.clip();
    captain(ctx, wx + ww / 2, wy + wh, t * ((g.bpm ?? 120) / 120), 1.1, { rim: C.paper });
    ctx.restore();
    ink(ctx, shape.round(wx, wy, ww, wh, 8));
    // Wheels and the coupling rod.
    for (const [x, r] of LOCO.wheels) locoWheel(ctx, x, r, this.wheel);
    const [[x0, r0], [x1]] = LOCO.wheels;
    const px = Math.cos(this.wheel) * 15;
    const py = -2 - r0 + Math.sin(this.wheel) * 15;
    shapeCel(ctx, shape.round(x0 + px - 6, py - 5, x1 - x0 + 12, 10, 5), { fill: C.paper, line: LINE.small });
    if (this.tootT > 0) {
      // The whistle: three rings of noise over it.
      const k = 1 - this.tootT / 0.7;
      const [hx, hy] = LOCO.whistle;
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = LINE.small;
      ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(hx, hy, 22 + i * 11 + k * 22, -2.4, -0.7);
        ctx.stroke();
      }
    }
  }
}

registerChaser("ghosttrain", GhostTrain);

export default {
  id: "haunted",
  name: "Creaky Manor",
  decoKinds: ["candelabra", "armor", "pumpkin", "clock"],
  perch: "bat",
  landingSign: "THE BACK DOOR",
  fall: { fx: "dust", text: "EEK!" },
  chaser: "ghosttrain",
  drawBackground,
  drawForeground,
  skins: { ledge, block, blockLegs, crumble, hook, lift, beat, ghost, shelf, bar, spring, switch: lever, balloon },
  decos: {
    candelabra: decoCandelabra,
    armor: decoArmor,
    clock: decoClock,
    pumpkin: decoPumpkin,
    stack: decoArmchair,
    shed: decoDoor,
    bat: decoBat,
  },
};
