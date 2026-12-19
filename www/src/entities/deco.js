// Dock dressing: lantern posts, life rings, rope coils, stacked cargo,
// perched gulls that take off as the hero runs by, and the dockhouse at the
// landing. None of it is solid; it sits behind the hero.
//
// Dressing comes in two finishes, and neither may compete with the things
// you can stand on or pick up:
//   - Small pieces that sit on the deck (the coil, a perched gull) and the
//     dockhouse at the landing are drawn like the playfield: ink outline,
//     flat fills, one shadow shape. They are mostly silver, with paper only
//     as an accent.
//   - Pieces that stand in the band the hero's cap and body travel through
//     (the lantern post, the life-ring post, the cargo) are a step quieter,
//     between the backdrop and the playfield: see QUIET. The cargo is soft
//     and slumped, a bale and tied sacks, never boxes or kegs: the game's
//     crates and barrels are things to jump on, and dressing must not look
//     like them.
// A bird in the air belongs to the backdrop: see drawAirborne().
import { PALETTE as C } from "../art/palette.js";
import { LINE, cached, makeLayer, layerRes, shape, cel, shapeCel, ink, inkBehind, rope, tone } from "../art/ink.js";
import { gull } from "../art/scenery.js";

const TAU = Math.PI * 2;
// Perched birds that take off as the hero runs past.
const BIRDS = new Set(["gull", "crow", "pigeon", "bat"]);

export class Deco {
  constructor(o) {
    this.type = "deco";
    this.kind = o.kind;
    this.x = o.x;
    this.y = o.y ?? 520; // the surface it stands on
    this.flip = !!o.flip;
    // Gull state.
    this.fly = 0;
    this.gx = 0;
    this.gy = 0;
  }

  get w() {
    return { lamp: 120, lifering: 60, coil: 60, stack: 140, shed: 300, gull: 40, crow: 40, pigeon: 40, bat: 40 }[this.kind] ?? 300;
  }

  update(dt, g) {
    if (!BIRDS.has(this.kind)) return;
    if (!this.fly && g.hero.x > this.x - 230 && g.hero.x < this.x + 60) {
      this.fly = 0.0001;
      g.hooks.sfx("gull");
    }
    if (this.fly) {
      this.fly += dt;
      this.gx += (90 + this.fly * 120) * dt;
      this.gy -= (160 + this.fly * 40) * dt;
    }
  }

  draw(ctx, g) {
    const td = g.theme?.decos?.[this.kind];
    if (this.fly && BIRDS.has(this.kind)) return drawAirborne(ctx, this, g, td);
    if (td) return td(ctx, this, g);
    const { x, y } = this;
    switch (this.kind) {
      case "lamp": {
        // The arm reaches back, to the left of the post: a boat or anything
        // else that comes up from behind covers the lantern before the post,
        // and nothing shows a lantern hanging out in front of it.
        const spr = cached("deco:lamp:back", 130, 190, paintLampPost);
        ctx.drawImage(spr.canvas, x - 110, y - 182, 130, 190);
        // The lantern swings gently from the arm.
        const sw = Math.sin(g.time * 1.6 + x) * 0.08;
        ctx.save();
        ctx.translate(x - 76, y - 156);
        ctx.rotate(sw);
        const lan = cached("deco:lantern", 44, 70, paintLantern);
        ctx.drawImage(lan.canvas, -22, -4, 44, 70);
        ctx.restore();
        break;
      }
      case "lifering": {
        const spr = cached("deco:lifering", 70, 110, paintLifePost);
        ctx.drawImage(spr.canvas, x - 35, y - 104, 70, 110);
        break;
      }
      case "coil": {
        const spr = cached("deco:coil", 72, 36, paintCoil);
        ctx.drawImage(spr.canvas, x - 36, y - 32, 72, 36);
        break;
      }
      case "stack": {
        const spr = cached(`deco:stack:${this.flip}`, 150, 130, (c) => paintStack(c, this.flip));
        ctx.drawImage(spr.canvas, x - 75, y - 124, 150, 130);
        break;
      }
      case "shed": {
        const spr = cached("deco:shed", 340, 290, paintShed);
        ctx.drawImage(spr.canvas, x - 30, y - 282, 340, 290);
        break;
      }
      case "gull": {
        // Perched. Once it takes off, drawAirborne() has it.
        const spr = cached("deco:gull", 64, 52, paintPerchedGull);
        ctx.drawImage(spr.canvas, x - 30, y - 46 + Math.sin(g.time * 2 + x) * 1.2, 64, 52);
        break;
      }
    }
  }
}

// ---------------------------------------------------------------- birds in the air

// A bird that takes off climbs straight through the arc of notes at the end
// of its ledge, just as the player is reading the jump. Only pickups and
// hazards may cross that band in the playfield finish, so a bird leaves the
// playfield the moment it is in the air: the gull turns into one of the
// backdrop's sky gulls (flat tones, no line), and every bird flies off into
// the distance, shrinking and fading, and has all but vanished by the time it
// is level with the top of the notes. A zone's own bird (g.theme.decos) gets
// the same flight; its function only has to draw the flying bird at full
// size, within AIR.box of its centre.
const AIR = {
  box: 96, // side of the square a flying bird is drawn in, centred on the bird
  gone: 1.2, // seconds from take-off until nothing is left to see
  speed: 0.8, // how fast it recedes: 1 / (1 + speed * t) of its size after t seconds
  blend: 0.12, // seconds over which the gull's ink outline dissolves as it lifts off
  gull: 1.5, // the flying gull's scale: as big as the perched one it takes over from
};
let air = null; // scratch layer: a fading bird must be one shape, or its parts show through each other

function drawAirborne(ctx, d, g, td) {
  const t = d.fly;
  if (t >= AIR.gone) return;
  const u = t / AIR.gone;
  const fade = 1 - u * u * (3 - 2 * u); // eases out: about a third left after 0.8 s
  const size = 1 / (1 + AIR.speed * t);
  const x = d.x + d.gx;
  const y = d.y - 24 + d.gy;
  if (td) {
    // The zone's function draws at the bird's place in the level.
    stamp(ctx, x, y, size, fade, (c) => {
      c.translate(-x, -y);
      td(c, d, g);
    });
    return;
  }
  const flap = Math.sin(t * 16);
  stamp(ctx, x, y, size, fade, (c) => gull(c, 0, 0, AIR.gull, flap, true));
  if (t < AIR.blend) stamp(ctx, x, y, size, fade * (1 - t / AIR.blend), (c) => gull(c, 0, 0, AIR.gull, flap));
}

// Paint something centred on the scratch layer, then put it on screen at
// (x, y), scaled and faded as a whole.
function stamp(ctx, x, y, size, opacity, paint) {
  if (!air) air = makeLayer(AIR.box, AIR.box, layerRes());
  const c = air.ctx;
  const half = AIR.box / 2;
  c.save();
  c.clearRect(0, 0, AIR.box, AIR.box);
  c.translate(half, half);
  paint(c);
  c.restore();
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.drawImage(air.canvas, x - half * size, y - half * size, AIR.box * size, AIR.box * size);
  ctx.restore();
}

// ---------------------------------------------------------------- shared parts

function dot(ctx, x, y, r, color = C.ink) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function line(ctx, pts, w = LINE.detail, color = C.ink) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

// The quiet finish for tall dressing. The hero's cap passes in front of a
// lantern arm and his body in front of a life ring every few seconds, so
// these must never be as strong as he is, or as the ledges, barrels and
// notes around them: a 3 px charcoal line instead of 4 px ink, mid-grey wood,
// silver where the bold finish has paper, slate where it has solid ink.
const QUIET = {
  line: LINE.small,
  ink: C.charcoal,
  wood: tone(3.5),
  woodShade: tone(2.9),
  trim: C.silver,
  trimShade: tone(3.3),
  dark: C.slate,
};

// The life ring in both finishes: bold on the dockhouse wall, quiet on its
// own post out on the docks.
const RING = {
  bold: { fill: C.paper, shade: C.silver, band: C.ink, ink: C.ink },
  quiet: { fill: C.silver, shade: tone(3.4), band: tone(2.8), ink: QUIET.ink, glint: C.paper },
};

// A wooden post with a cap, standing on y = 0.
function post(ctx, cx, top, w) {
  shapeCel(ctx, shape.rect(cx - w / 2, top, w, -top), { fill: QUIET.wood, shade: QUIET.woodShade, depth: w * 0.36, line: QUIET.line, outline: QUIET.ink });
  shapeCel(ctx, shape.round(cx - w / 2 - 4, top - 6, w + 8, 9, 3.5), { fill: QUIET.trim, shade: QUIET.trimShade, depth: 3, line: QUIET.line, outline: QUIET.ink });
}

// A life ring: a ring with four bands round it, in one of the RING finishes.
function lifeRing(ctx, cx, cy, R, r, look) {
  const ring = new Path2D();
  ring.arc(cx, cy, R, 0, TAU);
  ring.moveTo(cx + r, cy);
  ring.arc(cx, cy, r, 0, TAU, true);
  cel(ctx, ring, { fill: look.fill, shade: look.shade, bounds: [cx - R, cy - R, R * 2, R * 2], depth: (R - r) * 0.42 });
  ctx.fillStyle = look.band;
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * TAU) / 4;
    ctx.beginPath();
    ctx.arc(cx, cy, R, a - 0.27, a + 0.27);
    ctx.arc(cx, cy, r, a + 0.27, a - 0.27, true);
    ctx.closePath();
    ctx.fill();
  }
  if (look.glint) {
    // One highlight on the lit side.
    ctx.strokeStyle = look.glint;
    ctx.lineWidth = LINE.small;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(cx, cy, (R + r) / 2 + 1, Math.PI * 1.12, Math.PI * 1.38);
    ctx.stroke();
  }
  ink(ctx, ring, LINE.small, look.ink);
}

// ---------------------------------------------------------------- painted props

// A gallows post for the lantern: post, arm and brace under one outline,
// the arm reaching to the left. Painted in a 130 x 190 box, the foot of the
// post at (110, 182). (Drawn facing right, then mirrored: cel() keeps the
// light on the upper left.)
function paintLampPost(ctx) {
  ctx.translate(110, 182);
  ctx.scale(-1, 1);
  const parts = [
    shape.poly([[7, -98], [7, -114], [48, -158], [61, -158]]), // brace
    shape.round(-12, -170, 102, 13, 5), // arm
    shape.rect(-8, -170, 16, 170), // post
    shape.round(-14, -12, 28, 12, 3), // foot
  ];
  for (const p of parts) inkBehind(ctx, p, QUIET.line, QUIET.ink);
  for (const p of parts) cel(ctx, p, { fill: QUIET.wood, shade: QUIET.woodShade, depth: 5 });
  shapeCel(ctx, shape.round(-12, -177, 24, 9, 3.5), { fill: QUIET.trim, shade: QUIET.trimShade, depth: 3, line: QUIET.line, outline: QUIET.ink });
}

// The lantern: a slate hood and base round a silver glass with one paper
// glint. Painted in a 44 x 70 box, hanging from (22, 4).
function paintLantern(ctx) {
  ctx.translate(22, 4);
  // Bail handle.
  ctx.strokeStyle = QUIET.ink;
  ctx.lineWidth = QUIET.line;
  ctx.beginPath();
  ctx.arc(0, 10, 8, Math.PI, 0);
  ctx.stroke();
  // Glass.
  const glass = new Path2D();
  glass.moveTo(-10, 20);
  glass.bezierCurveTo(-16, 30, -15, 44, -9, 53);
  glass.lineTo(9, 53);
  glass.bezierCurveTo(15, 44, 16, 30, 10, 20);
  glass.closePath();
  cel(ctx, glass, { fill: QUIET.trim, shade: QUIET.trimShade, bounds: [-14, 20, 28, 33], depth: 6 });
  line(ctx, [[-4.5, 23], [-4.5, 51]], LINE.thin, QUIET.ink);
  line(ctx, [[4.5, 23], [4.5, 51]], LINE.thin, QUIET.ink);
  line(ctx, [[-9, 28], [-9.6, 37]], LINE.small, C.paper);
  ink(ctx, glass, QUIET.line, QUIET.ink);
  // Hood and base.
  ctx.fillStyle = QUIET.dark;
  ctx.strokeStyle = QUIET.ink;
  ctx.lineJoin = "round";
  ctx.lineWidth = QUIET.line;
  for (const p of [shape.poly([[-13, 21], [-7, 12], [7, 12], [13, 21]]), shape.rect(-12, 53, 24, 6)]) {
    ctx.fill(p);
    ctx.stroke(p);
  }
}

// A post with a life ring hung on it. Painted in a 70 x 110 box, the foot
// of the post at (35, 104).
function paintLifePost(ctx) {
  ctx.translate(35, 104);
  post(ctx, 0, -92, 14);
  lifeRing(ctx, 0, -58, 27, 12.5, RING.quiet);
}

// A coil of rope: two fat turns, then the top turn seen from above with the
// dark hole in it, and the loose end trailing off across the deck. Painted
// in a 72 x 36 box, resting on y = 32.
function paintCoil(ctx) {
  ctx.translate(36, 32);
  rope(ctx, [[17, -4], [27, -7], [31, -2.5]], 4, { core: C.paper });
  const turns = [
    [shape.round(-27, -12, 54, 12, 6), [-14, 0, 14]],
    [shape.round(-22.5, -19.5, 45, 11.5, 5.7), [-7, 7]],
  ];
  for (const [turn, ticks] of turns) {
    cel(ctx, turn, { fill: C.paper, shade: C.silver, depth: 3.5 });
    const [, ty, , th] = turn.bounds;
    ctx.save();
    ctx.clip(turn);
    for (const tx of ticks) line(ctx, [[tx - 3, ty + th], [tx + 3, ty]], LINE.thin);
    ctx.restore();
    ink(ctx, turn, LINE.small);
  }
  shapeCel(ctx, shape.oval(0, -21, 18, 7), { fill: C.paper, shade: C.silver, depth: 3, line: LINE.small });
  ctx.fillStyle = C.ink;
  ctx.fill(shape.oval(0, -21, 8.5, 2.6));
}

// --- cargo, in the quiet finish: soft, slumped shapes with no straight edge
// and no paper on top, so nothing in it reads as a step

// The burlap of the sacks: a step darker than the cotton of the bale.
const SACK = { fill: tone(3.55), shade: tone(3.0) };

// A cotton bale: a pillowy block, pinched where its two straps bind it.
// (x0, y0) is its top left; it rests on y0 + h.
function bale(ctx, x0, y0, w, h) {
  const x1 = x0 + w;
  const y1 = y0 + h;
  const cy = y0 + h / 2;
  const straps = [x0 + w * 0.3, x0 + w * 0.7];
  const p = shape.smooth([
    [x0 + 1, y0 + 1], [straps[0], y0 + 4], [(x0 + x1) / 2, y0 - 4], [straps[1], y0 + 4], [x1 - 1, y0 + 1],
    [x1 + 3, cy], [x1 - 1, y1], [straps[1], y1], [straps[0], y1], [x0 + 1, y1], [x0 - 3, cy],
  ]);
  cel(ctx, p, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 8 });
  ctx.save();
  ctx.clip(p);
  ctx.strokeStyle = QUIET.dark;
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (const sx of straps) {
    ctx.moveTo(sx, y0 - 6);
    ctx.quadraticCurveTo(sx - 2.5, cy, sx, y1 + 2);
  }
  ctx.stroke();
  ctx.restore();
  ink(ctx, p, QUIET.line, QUIET.ink);
}

// A burlap sack: a squat, lumpy bag with its bottom centre at the origin,
// `ht` tall to its top corners and `b` the half width of its bottom. No
// neck: it is widest at the floor and slumps, its top gathered by an ash
// rope band, with the two top corners standing up past the tie like ears
// and one fold running down from the tie. `lean` (-1..1) slumps the top
// that way, over whatever it rests against. Rotate the context to lay it
// down.
function sack(ctx, ht, b, lean = 0) {
  const s = lean * b * 0.45; // how far the top slumps sideways
  const tie = -0.7 * ht; // the rope band's middle
  const body = shape.smooth([
    [-1.0 * b, 0], [-0.3 * b, 0.04 * ht], [0.35 * b, 0.02 * ht], [1.02 * b, 0],
    [1.1 * b + s * 0.2, -0.2 * ht], [0.86 * b + s * 0.6, -0.46 * ht],
    [0.4 * b + s, tie + 0.06 * ht], // into the tie
    [0.66 * b + s, -0.9 * ht], [0.5 * b + s, -1.0 * ht], [0.08 * b + s, -0.86 * ht], // right ear and the dip
    [-0.36 * b + s, -1.0 * ht], [-0.6 * b + s, -0.92 * ht], // left ear
    [-0.42 * b + s, tie + 0.06 * ht],
    [-0.92 * b + s * 0.6, -0.44 * ht], [-1.12 * b + s * 0.2, -0.18 * ht],
  ]);
  cel(ctx, body, { fill: SACK.fill, shade: SACK.shade, depth: Math.max(5, b * 0.3) });
  // One fold, running down from the tie across the lit side of the belly.
  line(ctx, [[-0.12 * b + s, tie + 0.08 * ht], [-0.34 * b + s * 0.6, -0.42 * ht], [-0.4 * b + s * 0.3, -0.18 * ht]], LINE.thin, QUIET.ink);
  ink(ctx, body, QUIET.line, QUIET.ink);
  // The rope band round the gathered top.
  const tw = 0.98 * b;
  shapeCel(ctx, shape.round(-tw / 2 + s * 0.98 - 0.02 * b, tie - 3.5, tw, 7, 3.5), { fill: C.ash, shade: QUIET.trimShade, depth: 2.5, line: LINE.thin, outline: QUIET.ink });
}

// Cargo waiting on the dock: a cotton bale with a sack flopped across it,
// and a fat sack slumped against its end, its top over the bale's edge.
// Painted in a 150 x 130 box, standing on y = 124.
function paintStack(ctx, flip) {
  if (flip) {
    ctx.translate(150, 0);
    ctx.scale(-1, 1);
  }
  const base = 124;
  bale(ctx, 8, base - 44, 78, 44);
  ctx.save();
  ctx.translate(62, base - 50);
  ctx.rotate(-Math.PI / 2 + 0.12);
  sack(ctx, 40, 15, 0.4);
  ctx.restore();
  ctx.save();
  ctx.translate(108, base);
  ctx.rotate(-0.06);
  sack(ctx, 52, 27, -1);
  ctx.restore();
}

// The dockhouse at the landing: a wall, a roof, a door and a window, with a
// life ring and a lamp. It is the biggest piece of dressing in the zone and
// the hero ends the level in front of it, so it is in the QUIET finish: a
// 3 px charcoal line, a slate roof, a wood door, silver trim. The eave is a
// silver fascia with only a thin paper rim, shorter than the roof: a long
// unbroken paper line up there would read as a ledge to land on. Painted in
// a 340 x 290 box, the wall's left foot at (30, 282).
const SHED = { roof: C.slate, shingle: C.ash, pane: tone(2.6), wall: C.silver, wallShade: tone(3.3) };

function paintShed(ctx) {
  ctx.translate(30, 282);
  const w = 230;
  const h = 170;
  const q = { line: QUIET.line, outline: QUIET.ink };
  // Wall, leaning out a little toward the ground, with the roof's shadow
  // across the top of it.
  const wall = shape.poly([[-3, 0], [3, -h], [w - 3, -h], [w + 3, 0]]);
  ctx.fillStyle = SHED.wall;
  ctx.fill(wall);
  ctx.save();
  ctx.clip(wall);
  ctx.fillStyle = SHED.wallShade;
  ctx.fillRect(-10, -h, w + 20, 22);
  ctx.restore();
  ink(ctx, wall, QUIET.line, QUIET.ink);

  // Door: wood, with a Z brace and a knob.
  const door = shape.rect(28, -114, 58, 114);
  shapeCel(ctx, door, { fill: QUIET.wood, shade: QUIET.woodShade, depth: 7, ...q });
  line(ctx, [[30, -88], [84, -88]], LINE.detail, QUIET.ink);
  line(ctx, [[30, -30], [84, -30]], LINE.detail, QUIET.ink);
  line(ctx, [[30, -30], [84, -88]], LINE.detail, QUIET.ink);
  dot(ctx, 75, -58, 3.4, QUIET.ink);

  // Window: a slate pane, a paper cross and a silver sill.
  const pane = shape.round(124, -132, 62, 50, 4);
  ctx.fillStyle = SHED.pane;
  ctx.fill(pane);
  line(ctx, [[155, -130], [155, -84]], 5, C.paper);
  line(ctx, [[126, -107], [184, -107]], 5, C.paper);
  ink(ctx, pane, QUIET.line, QUIET.ink);
  shapeCel(ctx, shape.round(117, -84, 76, 10, 3.5), { fill: QUIET.trim, shade: QUIET.trimShade, depth: 3, ...q });

  lifeRing(ctx, 198, -38, 21, 9.5, RING.quiet);

  // A lamp on a bracket at the corner.
  line(ctx, [[w + 1, -142], [w + 34, -142], [w + 34, -134]], LINE.small, QUIET.ink);
  shapeCel(ctx, shape.oval(w + 34, -120, 8.5), { fill: C.paper, shade: C.silver, depth: 3.5, ...q });
  shapeCel(ctx, shape.poly([[w + 20, -124], [w + 27, -135], [w + 41, -135], [w + 48, -124]]), { fill: QUIET.dark, ...q });

  // Roof: one slate gable with two shingle courses, on a silver fascia.
  const roof = shape.poly([[-22, -h + 2], [w / 2 - 4, -h - 76], [w + 22, -h + 2]]);
  ctx.fillStyle = SHED.roof;
  ctx.fill(roof);
  ctx.save();
  ctx.clip(roof);
  for (const k of [0.36, 0.68]) {
    const y = -h + 2 - 78 * k;
    line(ctx, [[-30, y], [w + 30, y]], LINE.detail, SHED.shingle);
  }
  ctx.restore();
  ink(ctx, roof, QUIET.line, QUIET.ink);
  const eave = shape.round(-12, -h - 4, w + 24, 11, 4);
  shapeCel(ctx, eave, { fill: QUIET.trim, shade: QUIET.trimShade, depth: 3, ...q });
  ctx.save();
  ctx.clip(eave);
  line(ctx, [[-14, -h - 1.5], [w + 14, -h - 1.5]], LINE.small, C.paper);
  ctx.restore();
  ink(ctx, eave, QUIET.line, QUIET.ink);
}

// A gull standing: one fat paper body and head under a single outline, a
// folded silver wing with a dark tip, a dark beak. Painted in a 64 x 52 box,
// its feet at (30, 46).
function paintPerchedGull(ctx) {
  ctx.translate(30, 46);
  line(ctx, [[-3, -10], [-4, 0]], LINE.detail);
  line(ctx, [[4, -10], [4, 0]], LINE.detail);
  const body = new Path2D();
  body.moveTo(-23, -15);
  body.bezierCurveTo(-15, -30, 8, -33, 14, -22);
  body.bezierCurveTo(17, -13, 6, -7, -6, -8);
  body.bezierCurveTo(-13, -9, -18, -11, -23, -15);
  body.closePath();
  const head = shape.oval(12, -31, 8.5);
  inkBehind(ctx, body, LINE.small);
  inkBehind(ctx, head, LINE.small);
  cel(ctx, body, { fill: C.paper, shade: C.silver, bounds: [-23, -31, 39, 24], depth: 5 });
  ctx.fillStyle = C.paper;
  ctx.fill(head);
  // Folded wing with a dark tip.
  const wing = new Path2D();
  wing.moveTo(-12, -22);
  wing.bezierCurveTo(-4, -26, 7, -22, 4, -15);
  wing.bezierCurveTo(-4, -13, -14, -14.5, -24, -15);
  wing.closePath();
  ctx.fillStyle = C.silver;
  ctx.fill(wing);
  ctx.save();
  ctx.clip(wing);
  ctx.fillStyle = C.ink;
  ctx.fillRect(-26, -24, 13, 12);
  ctx.restore();
  ink(ctx, wing, LINE.thin);
  // Beak and eye.
  const beak = shape.poly([[19.5, -34], [30, -30], [19.5, -27.5]]);
  ctx.fillStyle = C.ink;
  ctx.fill(beak);
  ink(ctx, beak, LINE.thin);
  dot(ctx, 14.5, -33.5, 1.9);
}
