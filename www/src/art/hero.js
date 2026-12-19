// The hero: the 1928 riverboat deckhand mouse, drawn entirely with vector paths.
// Only the 1928 public-domain design is used: tall white pilot's cap, pie-cut
// eyes, short upturned snout with a big oval nose, round black ears on the
// back of the head, big bare black hands (no gloves), light two-button
// shorts, big light shoes, thin tail.
// All hero drawing stays behind drawHero(ctx, state).
//
// Finish ("Ink & Cel"): solid ink masses, paper parts with a 4 px ink outline
// and ONE crisp shadow shape on the lower right, rubber-hose limbs of uniform
// width, and a thin paper halo round the whole silhouette so the black body
// reads on dark backdrops.
import { CONFIG } from "../config.js";
import { PALETTE as C } from "./palette.js";
import { alpha, cel } from "./ink.js";

const TAU = Math.PI * 2;
const PI = Math.PI;
const FACES = new Set(["grin", "smile", "shock"]);

// Line weights in hero units (pixels at scale 1).
const OUT = 4;      // outline of the paper parts: face, shorts, shoes, cap
const DETAIL = 2.6; // interior lines: mouth, cuffs
const BUTTON = 2.4; // the buttons' outline
const LEG = 5;
const ARM = 4.5;
const TAIL = 3.5;
const HALO = 2.5;   // paper rim outside the silhouette

// Proportions, after the 1928 model: a head a little smaller than the rig
// was first drawn with (HEAD_K scales everything in head space), and long
// hose legs (LIFT raises the pelvis of every upright pose).
const HEAD_K = 0.93;
const LIFT = 7;
const ANKLE = 16; // sole to the middle of the shoe's cuff, where the leg ends
// Line widths are given at scale 1; inside the scaled head they are divided
// back by HEAD_K so every outline keeps its weight.
let lw = 1;

// Ground covered by one step (half a run cycle), in hero units: a foot
// lands every HERO_STRIDE * scale pixels he runs.
export const HERO_STRIDE = 70;

// Run-cycle angle of a state: PI per step, a foot lands at PI / 2 (mod PI).
// The game's `phase` grows by CONFIG.strideRate radians for every pixel he
// runs, so it is really a distance. The gait is geared to that distance, so
// one step always covers HERO_STRIDE and the planted foot stays put on the
// ground whatever the stride rate, the run speed or the hero's scale.
function gaitOf(s) {
  if (s.gait !== undefined) return s.gait;
  const perPixel = CONFIG.strideRate > 0 ? CONFIG.strideRate : PI / HERO_STRIDE;
  return (((s.phase ?? 0) / perPixel) * PI) / (HERO_STRIDE * (s.scale ?? 1));
}

/**
 * state = {
 *   x, y        feet position in screen space
 *   pose        "run" | "jump" | "fall" | "swing" | "hurt" | "dance" |
 *               "caught" | "stand" | "slide" | "dive"
 *               (anything else is drawn as "run")
 *   t           time in seconds (for idle motion)
 *   phase       how far he has run, as the game counts it:
 *               CONFIG.strideRate radians per pixel
 *   gait        optional run-cycle angle (PI per step) that overrides the
 *               one worked out from `phase`; for previews
 *   face        optional "grin" | "smile" | "shock": overrides the pose's
 *               expression; for previews
 *   squash      vertical scale (>1 stretch, <1 squash)
 *   whistle     0..1, puckered whistle mouth while > 0
 *   scale       overall scale
 *   beat        0..1 pulse on the music beat
 *   shadow      false: no ground shadow
 *   reach       { dx, dy }: the hook both hands hold ("swing"), as an
 *               offset from his feet in the same units as x and y
 *   halo        false: no paper rim
 *   speed       optional run speed in px/s: more lean the faster he goes
 *   dash        optional, true during the washboard dash: legs become a
 *               spinning wheel
 * }
 */
export function drawHero(ctx, s) {
  if (ctx.globalAlpha < 0.99 && drawFaded(ctx, s)) return;
  paint(ctx, s);
}

function paint(ctx, s) {
  const scale = s.scale ?? 1;
  const pose = Object.prototype.hasOwnProperty.call(POSES, s.pose) ? s.pose : "run";
  const rig = finish(POSES[pose](s, s.t ?? 0, gaitOf(s), s.beat ?? 0));
  if (FACES.has(s.face)) rig.face = s.face;
  const sq = (s.squash ?? 1) * rig.sq;
  const sx = scale / Math.sqrt(sq);
  const sy = scale * sq;
  if (s.reach) {
    // Rubber-hose arms stretched all the way up to the hook.
    const hook = hookAt(s, sq);
    rig.handF = hook;
    rig.elbowF = { x: -6, y: 0 };
    rig.handB = { x: hook.x - 10, y: hook.y + 6 };
    rig.elbowB = { x: -10, y: 0 };
  }

  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.scale(sx, sy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Ground shadow while he is on the floor.
  const floor = pose === "run" || pose === "stand" || pose === "dance" || pose === "slide";
  if (s.shadow !== false && (floor || (s.shadow === true && (pose === "hurt" || pose === "caught")))) {
    ctx.fillStyle = alpha(C.ink, 0.24);
    ctx.beginPath();
    ctx.ellipse(rig.shadowX, 1.5, rig.shadowW, 4.5, 0, 0, TAU);
    ctx.fill();
  }

  // Two passes over the same figure: first every part as a widened paper
  // stroke (the halo), then the figure itself on top. No offscreen canvas.
  rig.rim = s.halo ?? ctx.globalAlpha > 0.99;
  if (rig.rim) {
    ctx.strokeStyle = C.paper;
    figure(ctx, rig, s, true);
  }
  figure(ctx, rig, s, false);
  ctx.restore();
}

// The hook both hands hold, in hero units from his feet. `reach` is its
// offset in world units; `sq` is the squash he is drawn with.
function hookAt(s, sq) {
  const scale = s.scale ?? 1;
  return { x: (s.reach.dx * Math.sqrt(sq)) / scale, y: s.reach.dy / (scale * sq) };
}

// Translucent draws (the film ghost, fades): the figure is painted opaque
// into one reusable scratch canvas and stamped through the context's alpha,
// so that overlapping parts do not show through each other. Returns false
// when it cannot be done this way (the caller then paints directly).
let scratch = null;
function drawFaded(ctx, s) {
  if (typeof document === "undefined" || !ctx.getTransform) return false;
  const m = ctx.getTransform();
  if (m.b || m.c || !(m.a > 0) || !(m.d > 0)) return false;
  // Room round the feet in world units, with slack for squash and stretch.
  const sc = s.scale ?? 1;
  let left = 205 * sc;
  let right = 120 * sc;
  let up = 280 * sc;
  const down = 34 * sc;
  if (s.reach) {
    left = Math.max(left, 40 * sc - s.reach.dx);
    right = Math.max(right, 40 * sc + s.reach.dx);
    up = Math.max(up, 40 * sc - s.reach.dy);
  }
  const w = Math.ceil((left + right) * m.a) + 2;
  const h = Math.ceil((up + down) * m.d) + 2;
  if (w > 2048 || h > 2048) return false;
  if (!scratch) scratch = document.createElement("canvas");
  if (scratch.width < w || scratch.height < h) {
    scratch.width = Math.max(scratch.width, w);
    scratch.height = Math.max(scratch.height, h);
  }
  // Where his feet are on the screen, and a whole-pixel place for the stamp.
  const fx = m.a * s.x + m.e;
  const fy = m.d * s.y + m.f;
  const x0 = Math.floor(fx - left * m.a);
  const y0 = Math.floor(fy - up * m.d);
  const g = scratch.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(m.a, 0, 0, m.d, fx - x0, fy - y0);
  paint(g, { ...s, x: 0, y: 0 });
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0, w, h, x0, y0, w, h);
  ctx.restore();
  return true;
}

// ---------------------------------------------------------------- rig

// A pose is a function (state, t, gait, beat) -> rig. Everything is in the
// feet frame: origin on the ground under him, x forward, y down.
//   px, py, lean    pelvis position and torso rotation about it
//   hip, waist      rotation of the shorts when he bends at the waist (the
//                   torso then keeps `lean`), and the point of the shorts,
//                   in their own space, that the torso's base is pinned to
//   stretch         lengthens the torso from its base
//   deck            he lies on the ground: the torso is cut off flat there
//   sq              the pose's own squash (multiplies state.squash)
//   head, tilt      head centre (default: on top of the torso) and rotation
//   foot*           { x, y, a }: sole point under the ankle and shoe pitch
//                   (a > 0 points the toe down)
//   knee*, elbow*   how far the hose bows away from the straight line
//   hand*           hand positions
function rigBase() {
  return {
    px: 0, py: -48 - LIFT, lean: 0.08, sq: 1, stretch: 1,
    hip: null, waist: WAIST, deck: false,
    head: null, tilt: 0,
    capAt: CAP_AT, capUp: 0, capTilt: 0, capSq: 1,
    earA: EAR_A, earB: EAR_B,
    footF: { x: 10, y: 0, a: 0 }, footB: { x: -8, y: 0, a: 0 },
    kneeF: { x: 0, y: 0 }, kneeB: { x: 0, y: 0 },
    handF: { x: 20, y: -54 }, handB: { x: -18, y: -54 },
    elbowF: { x: 6, y: 2 }, elbowB: { x: -6, y: 2 },
    tailAng: 0.25, tailLen: 44, tailWave: 0, tailCurl: 1,
    face: "grin",
    wheel: 0,         // 1: the legs are a spinning wheel, turned to `spin`
    spin: 0,
    bill: true,       // false hides the cap's visor
    dome: true,       // false: no black dome on top of the head (the cap lies over it)
    capRim: false,    // the cap keeps its paper rim where it lies over his head
    capHand: false,   // the far hand is drawn last, on top of the cap
    handsOver: false, // both hands are drawn last, on top of the head and cap
    rim: true,        // set by paint: the paper halo is on
    shadowX: 2, shadowW: 25,
  };
}

// Face features in head space: eyes [x, y, rx, ry] and the nose. After the
// 1928 frame, the face sits forward of the round black head: the eyes are
// high on its front, under the visor, with the nose just ahead of them.
const EYE_A = [29.8, -7.4, 3.5, 8.1]; // the near eye
const EYE_B = [39.1, -9.2, 3.2, 7.6]; // the far eye
const EYE_LEAN = -0.4; // narrow ovals, their tops leaning toward the back
// Big black bean on the end of the short snout, tipped well up: its centre,
// half length and half thickness, and its angle (negative: tip up).
const NOSE = { x: 56.2, y: -7.8, rx: 11.2, ry: 6.9, a: -0.8 };
const EAR_A = { x: -27, y: -7 };  // at the back of the head
const EAR_B = { x: -27, y: -43.6 }; // the far ear: up behind the top of the cap
// The round black dome on top of the head, between the cap's crown and its
// visor (the crown covers its back, the visor its lower front).
const DOME = { x: 8.6, y: -35.8, r: 10.5 };
// The cap sits on the back of the head, tipped well back: CAP_AT is the
// middle of the crown's base, CAP_ROT the turn of the crown's sides.
const CAP_AT = { x: 2.1, y: -20.5 };
const CAP_ROT = -0.717;
const TORSO_BASE = -24;           // the torso's flat base, in pelvis space
const WAIST = { x: 0, y: TORSO_BASE };

// Joints that hang off the pelvis. Worked out once: a pose that needs them
// calls this itself and may then move them.
function finish(r) {
  if (r.shF) return r;
  const c = Math.cos(r.lean);
  const s = Math.sin(r.lean);
  // Shorts space and torso space to the feet frame. They are one and the
  // same unless he bends at the waist.
  let hips = (x, y) => ({ x: r.px + x * c - y * s, y: r.py + x * s + y * c });
  let chest = hips;
  if (r.hip !== null) {
    const hc = Math.cos(r.hip);
    const hs = Math.sin(r.hip);
    hips = (x, y) => ({ x: r.px + x * hc - y * hs, y: r.py + x * hs + y * hc });
    const w = hips(r.waist.x, r.waist.y);
    chest = (x, y) => ({ x: w.x + x * c - (y - TORSO_BASE) * s, y: w.y + x * s + (y - TORSO_BASE) * c });
  }
  const up = (y) => TORSO_BASE + (y - TORSO_BASE) * r.stretch;
  r.shF = chest(5, up(-38));
  r.shB = chest(-5, up(-38));
  r.hipF = hips(8, -5);
  r.hipB = hips(-6, -5);
  r.tailRoot = hips(-20, -9);
  if (!r.head) r.head = chest(6, up(-70));
  return r;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (v) => v * v * (3 - 2 * v);

// Eased curve through [u, value] keys.
function keyed(keys, u) {
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i][0]) {
      const [u0, v0] = keys[i - 1];
      const [u1, v1] = keys[i];
      return v0 + (v1 - v0) * ease((u - u0) / (u1 - u0));
    }
  }
  return keys[keys.length - 1][1];
}

// The run is a bounding gait: each foot is planted for STANCE of its
// two-unit cycle (36% of the time), so he is in the air between steps.
const STANCE = 0.72;
// Shoe pitch through one cycle of a running foot (u 0..STANCE planted, then
// in the air): heel strike with the toe up, flat, heel peels off, the foot
// kicks up behind, then swings through to the next heel strike.
const RUN_PITCH = [[0, -0.36], [0.14, 0], [0.42, 0], [STANCE, 0.62], [1.04, 0.95], [1.5, 0.28], [1.82, -0.42], [2, -0.36]];
const SHOE_TOE = 25; // sole length ahead of the foot point
const SHOE_HEEL = 8; // and behind it
const LEG_LEN = 37 + LIFT; // hip to ankle, standing
const ARM_LEN = 40;  // shoulder to wrist along a bent arm
const SWING_TUCK = 24; // how far he can sink by pulling his knees up on a hook

// One running foot at cycle angle `a`. It lands at a = PI/2 and travels
// back along the ground at exactly HERO_STRIDE per PI (so it stays planted
// while the world scrolls), then lifts and swings forward.
function runFoot(a, x0) {
  let u = ((a - PI / 2) / PI) % 2;
  if (u < 0) u += 2;
  const half = (HERO_STRIDE * STANCE) / 2;
  const pitch = keyed(RUN_PITCH, u);
  // Lift the foot point so the lowest corner of the pitched sole is the
  // part that touches down.
  const rock = Math.max(SHOE_TOE * Math.sin(pitch), -SHOE_HEEL * Math.sin(pitch), 0);
  // ...and shift it so the toe does not creep back as the heel peels off.
  x0 += SHOE_TOE * (1 - Math.cos(Math.max(0, pitch)));
  if (u < STANCE) return { x: x0 + half - HERO_STRIDE * u, y: -rock, a: pitch };
  const air = 2 - STANCE;
  const v = (u - STANCE) / air;
  const v2 = v * v;
  const v3 = v2 * v;
  // Hermite swing whose speed matches the planted foot at both ends.
  const m = -HERO_STRIDE * air;
  const x = x0 + half * (-4 * v3 + 6 * v2 - 1) + m * (2 * v3 - 3 * v2 + v);
  return { x, y: -rock - 15 * Math.sin(PI * Math.pow(v, 0.85)), a: pitch };
}

// Knee of a leg that must keep its length: the further the ankle comes in
// toward the hip, the more the hose bows out, forward and a little down.
function knee(hip, foot) {
  const ax = foot.x + Math.sin(foot.a) * ANKLE - hip.x;
  const ay = foot.y - Math.cos(foot.a) * ANKLE - hip.y;
  const d = Math.hypot(ax, ay) || 1;
  const bow = 2.5 + Math.sqrt(Math.max(0, 3 * (LEG_LEN * LEG_LEN - d * d))) / 2;
  // The side of the leg that faces forward.
  let nx = ay / d;
  let ny = -ax / d;
  if (nx + ny * 0.3 < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { x: nx * bow, y: ny * bow };
}

// Elbow of a bent arm that must keep its length: the closer the hand comes
// to the shoulder, the further the hose bows out behind the line between
// them. A stretched arm still sags a little, like a hose.
function elbow(sh, hand) {
  const ax = hand.x - sh.x;
  const ay = hand.y - sh.y;
  const d = Math.hypot(ax, ay) || 1;
  const bow = Math.max(4, Math.sqrt(Math.max(0, ARM_LEN * ARM_LEN - d * d)));
  const side = ay > 0 ? -1 : 1; // the perpendicular that points backward
  return { x: (side * ay * bow) / d, y: (-side * ax * bow) / d };
}

// A near arm thrown up comes out from behind the head through the gap
// between the cap's visor and the nose; anywhere else it seems to grow out
// of one of them. Puts the hand `out` beyond that gap, the forearm turned a
// little more upright, and bows the hose so it passes through the gap
// (call after finish).
const BROW_GAP = { x: 38.5, y: -28.5 }; // in head space, before HEAD_K
function armUp(r, out, turn = -0.3) {
  const c = Math.cos(r.tilt);
  const s = Math.sin(r.tilt);
  const gx = r.head.x + HEAD_K * (BROW_GAP.x * c - BROW_GAP.y * s);
  const gy = r.head.y + HEAD_K * (BROW_GAP.x * s + BROW_GAP.y * c);
  const dx = gx - r.shF.x;
  const dy = gy - r.shF.y;
  const d = Math.hypot(dx, dy) || 1;
  const ct = Math.cos(turn);
  const st = Math.sin(turn);
  const hx = gx + ((dx * ct - dy * st) / d) * out;
  const hy = gy + ((dx * st + dy * ct) / d) * out;
  // Control point of the curve from the shoulder to the hand that goes
  // through the gap, as an offset from the middle of that line.
  const u = d / (d + out);
  const k = 2 * u * (1 - u);
  r.handF = { x: hx, y: hy };
  r.elbowF = {
    x: (gx - (1 - u) * (1 - u) * r.shF.x - u * u * hx) / k - (r.shF.x + hx) / 2,
    y: (gy - (1 - u) * (1 - u) * r.shF.y - u * u * hy) / k - (r.shF.y + hy) / 2,
  };
}

const POSES = {
  run(s, t, ph) {
    const r = rigBase();
    const fast = clamp01(((s.speed ?? 320) - 320) / 240);
    const dash = s.dash ? 1 : 0;
    const w = 2 * ph - PI; // 0 at each footfall, TAU a step
    // Lowest in the middle of each step, highest in the air between steps.
    // In the dash the body rides level over the whirling legs, leaning into
    // the wind, high enough for the legs to show as spokes under the shorts.
    const bob = (dash ? 1 : 4.5) * Math.cos(w - 0.72 * PI);
    // Squash as the weight comes down, stretch into the air.
    r.sq = dash ? 1 : 1 - 0.055 * Math.cos(w - 0.5 * PI);
    r.px = 3 + 3 * dash;
    r.py = -47 - LIFT + bob;
    r.lean = 0.22 + 0.06 * fast + 0.16 * dash + 0.035 * Math.sin(w - 0.3 * PI);
    r.tilt = 0.02 + 0.045 * Math.cos(w - 0.9 * PI) - 0.05 * dash;
    r.capUp = 2.2 * Math.max(0, Math.cos(w - 0.1 * PI));
    r.capTilt = -0.035 * Math.cos(w - 0.1 * PI) - 0.16 * dash;
    finish(r);

    // Undo the squash across, so planted feet stay put.
    const k = Math.sqrt(r.sq * (s.squash ?? 1));
    r.footF = runFoot(ph, -2);
    r.footB = runFoot(ph + PI, -2);
    r.footF.x *= k;
    r.footB.x *= k;
    r.kneeF = knee(r.hipF, r.footF);
    r.kneeB = knee(r.hipB, r.footB);
    r.wheel = dash;
    // Fast enough to whirl, slow enough that three shoes never look as if
    // they turn backwards from one frame to the next.
    r.spin = ph * 1.2;

    // Arms pump opposite to the legs: one fist swings out in front of the
    // belly at arm's length while the other tucks up behind the back. Each
    // fist stays clear of the body at every point of the step: it swings
    // out and back on its own side, then snaps across to the other side in
    // one go as the legs pass, so he never runs without hands and a fist
    // never melts into his black chest. Near the pass the front fist drops
    // to the belly, clear of his jaw, so the forearm never closes a pocket
    // of paper under his chin. Both arms hang from the middle of
    // the chest (the body hides the shoulders), so the two steps of the
    // cycle look alike.
    const chest = { x: (r.shF.x + r.shB.x) / 2, y: (r.shF.y + r.shB.y) / 2 };
    r.shF = r.shB = chest;
    // v: -1 (right back) .. 1 (right out in front); dv: which way it goes.
    const pump = (v, dv) => {
      const a = Math.pow(Math.abs(v), 0.6);
      const front = v > 0 || (v === 0 && dv > 0);
      const hand = {
        x: chest.x + (front ? 32 + 12 * a : -25 - 10 * a),
        y: chest.y + (front ? 24 - 10 * a : 4 - 5 * a) + bob * 0.4,
      };
      return { hand, elbow: elbow(chest, hand) };
    };
    // In the dash the legs do the work: the arms hold a sprinter's pose
    // and just shiver.
    const swing = dash ? 1 : -Math.sin(ph);
    const dswing = dash ? 0 : -Math.cos(ph);
    const aF = pump(swing, dswing);
    const aB = pump(-swing, -dswing);
    r.handF = aF.hand;
    r.elbowF = aF.elbow;
    r.handB = aB.hand;
    r.elbowB = aB.elbow;
    if (dash) {
      const j = 2.5 * Math.sin(2 * ph);
      r.handF.y += j;
      // The far arm is thrown straight back, clear of his back and shorts.
      r.handB = { x: chest.x - 39, y: chest.y - 5 - j };
      r.elbowB = elbow(chest, r.handB);
    }

    r.tailAng = 0.34 - 0.1 * fast + 0.12 * Math.cos(w - 1.25 * PI);
    r.tailLen = 46;
    if (dash) {
      // The tail streams out behind him.
      r.tailAng = 0.1 + 0.05 * Math.cos(w - 1.25 * PI);
      r.tailLen = 48;
      r.tailCurl = 0.6;
    }
    r.tailWave = 0.09 * Math.cos(w - 1.6 * PI);
    r.shadowX = 0;
    r.shadowW = dash ? 36 : 28 + 3.5 * Math.cos(w - 0.72 * PI);
    return r;
  },

  jump() {
    const r = rigBase();
    r.lean = 0.1;
    r.tilt = -0.14;
    r.footF = { x: 22, y: -22, a: -0.3 };
    r.kneeF = { x: 12, y: -12 };
    r.footB = { x: -24, y: -5, a: 0.75 };
    r.kneeB = { x: -3, y: 7 };
    r.handF = { x: 44, y: -72 };
    r.elbowF = { x: 0, y: -10 };
    r.handB = { x: -42, y: -104 };
    r.elbowB = { x: 8, y: 4 };
    r.tailAng = -0.25;
    r.tailLen = 46;
    r.capUp = 1;
    return r;
  },

  fall(s, t) {
    const r = rigBase();
    const w = Math.sin(t * 22);
    r.lean = -0.05;
    r.tilt = 0.12;
    r.footF = { x: 17, y: 2 + w * 4, a: 0.3 + w * 0.12 };
    r.kneeF = { x: 8, y: 0 };
    r.footB = { x: -18, y: 0 - w * 4, a: 0.45 - w * 0.12 };
    r.kneeB = { x: -8, y: 0 };
    finish(r);
    armUp(r, 36 + w * 4);
    r.handB = { x: -57, y: -128 - w * 4 };
    r.elbowB = { x: -10, y: 8 };
    r.tailAng = 1.25;
    r.tailLen = 44;
    r.tailWave = 0.12 * w;
    r.capUp = 3 + w;
    r.capTilt = 0;
    return r;
  },

  // Hanging from a hook by both hands: the body leans along the line to the
  // hook like a pendulum bob, legs trailing behind. On a short rope the hook
  // is down among his head and cap: as he passes under it he pulls his knees
  // up and hangs lower, so the cap stays below his hands.
  swing(s, t) {
    const r = rigBase();
    const w = Math.sin(t * 10);
    // The hook from his feet. Without `reach`, as for the film ghost, it is
    // where a hook usually is.
    const hook = s.reach ? hookAt(s, s.squash ?? 1) : { x: 24, y: -216 };
    const up = -hook.y;
    const over = clamp01(1 - (Math.abs(hook.x) - 20) / 45); // 1: right above him
    const tuck = Math.min(SWING_TUCK, Math.max(0, 205 - up)) * over;
    const k = tuck / SWING_TUCK;
    // He does not lean into a hook that is close in front of his face.
    const near = clamp01((150 - Math.hypot(hook.x, up - 86)) / 50) * clamp01(hook.x / 40);
    const rope = 0.55 * Math.max(-1, Math.min(1, Math.atan2(hook.x, up))) * (1 - 0.75 * near);
    r.py = -48 - LIFT + tuck;
    r.lean = -0.06 + rope;
    r.tilt = -0.2 + rope * 0.8 + 0.3 * near;
    finish(r);

    // Feet swing round the pelvis with the lean, and come up under him in
    // the tuck.
    const c = Math.cos(rope);
    const sn = Math.sin(rope);
    const hang = (x, y, a) => {
      const dx = x - r.px;
      const dy = y - r.py;
      return { x: r.px + dx * c - dy * sn, y: r.py + dx * sn + dy * c, a: a + rope };
    };
    const bend = (hip, foot) => {
      const kn = knee(hip, foot);
      return { x: -5 + (kn.x + 5) * k, y: kn.y * k };
    };
    r.footF = hang(-4 + 12 * k, w * 3 - 4 * k, 0.5 - 0.3 * k);
    r.kneeF = bend(r.hipF, r.footF);
    r.footB = hang(-24 + 14 * k, -6 - w * 3 - 2 * k, 0.7 - 0.3 * k);
    r.kneeB = bend(r.hipB, r.footB);
    // Both arms straight up, both hands on the hook.
    r.handF = hook;
    r.elbowF = { x: -6, y: 0 };
    r.handB = { x: hook.x - 10, y: hook.y + 6 };
    r.elbowB = { x: -10, y: 0 };
    r.handsOver = true;
    r.tailAng = 0.9 + rope;
    r.tailWave = 0.1 * w;
    return r;
  },

  dance(s, t, ph, beat) {
    const r = rigBase();
    const k = Math.sin(t * TAU); // one cycle per second at 120 bpm half-time
    const hop = -Math.max(0, Math.sin(t * TAU * 2)) * 8 - beat * 3;
    r.py = -48 - LIFT + hop;
    r.lean = k * 0.1;
    r.tilt = k * 0.12;
    r.footF = k > 0 ? { x: 26, y: -20 + hop * 0.5, a: -0.35 } : { x: 9, y: 0, a: 0 };
    r.footB = k > 0 ? { x: -9, y: 0, a: 0 } : { x: -27, y: -20 + hop * 0.5, a: 0.5 };
    r.kneeF = { x: 6, y: -6 };
    r.kneeB = { x: -6, y: -6 };
    finish(r);
    armUp(r, 32 + k * 6);
    r.handB = { x: -58, y: -132 + hop + k * 8 };
    r.elbowB = { x: -10, y: 8 };
    r.tailAng = 0.3 + k * 0.2;
    r.tailWave = 0.1 * Math.sin(t * TAU * 2);
    r.capUp = Math.max(0, -hop) * 0.25;
    r.shadowW = 25 + hop * 0.5;
    return r;
  },

  hurt(s, t) {
    const r = rigBase();
    const w = Math.sin(t * 30) * 3;
    r.lean = -0.25;
    r.tilt = -0.25;
    r.footF = { x: 20, y: -12, a: -0.5 };
    r.kneeF = { x: 4, y: 6 };
    r.footB = { x: -8, y: 0, a: 0.1 };
    r.kneeB = { x: -9, y: 0 };
    r.handF = { x: 42, y: -74 + w };
    r.elbowF = { x: -2, y: -8 };
    r.handB = { x: -54, y: -86 - w };
    r.elbowB = { x: 0, y: 6 };
    r.tailAng = -0.3;
    r.tailWave = 0.04 * w;
    r.capUp = 5;
    r.capTilt = -0.1;
    r.face = "shock";
    return r;
  },

  caught(s, t) {
    const r = rigBase();
    const w = Math.sin(t * 26);
    r.lean = 0;
    r.tilt = -0.15;
    r.footF = { x: 12 + w * 11, y: -7 - Math.abs(w) * 6, a: -0.25 * w };
    r.kneeF = { x: 8, y: 0 };
    r.footB = { x: -12 - w * 11, y: -7 - Math.abs(w) * 6, a: 0.25 * w + 0.2 };
    r.kneeB = { x: -8, y: 0 };
    finish(r);
    armUp(r, 32.7 + w * 4);
    r.handB = { x: -57, y: -136 - w * 4 };
    r.elbowB = { x: -12, y: 6 };
    r.tailAng = 0.6;
    r.tailWave = 0.14 * w;
    r.capUp = 5 + w;
    r.capTilt = -0.05;
    r.face = "shock";
    return r;
  },

  stand(s, t) {
    const r = rigBase();
    const breathe = Math.sin(t * 3) * 1.5;
    r.py = -48 - LIFT + breathe;
    r.footF = { x: 11, y: 0, a: 0 };
    r.footB = { x: -9, y: 0, a: 0 };
    // Ready stance: one fist up in front, the other behind his back.
    finish(r);
    r.handF = { x: r.shF.x + 33, y: r.shF.y + 7 + breathe * 0.6 };
    r.elbowF = elbow(r.shF, r.handF);
    r.handB = { x: r.shB.x - 33, y: r.shB.y + 4 + breathe * 0.6 };
    r.elbowB = elbow(r.shB, r.handB);
    // As in the 1928 frame, the tail droops from the shorts toward the deck
    // and curls only at its tip.
    r.tailAng = -1;
    r.tailLen = 54;
    r.tailCurl = 0.35;
    r.tailWave = 0.06 * Math.sin(t * 2.2);
    r.face = "smile";
    return r;
  },

  // A low feet-first slide that fits under a 54 px bar: flat on his back
  // with his hips rolled back and his head up, looking along his body. The
  // lead leg is straight with its sole forward and the other knee is up.
  // His cap has tipped right back, and the far hand clamps it on from
  // underneath.
  slide(s, t) {
    const r = rigBase();
    const w = Math.sin(t * 34); // rattling over the planks
    r.sq = 0.9;
    r.px = 14;
    r.py = -15.4;
    r.hip = -0.75;
    // The chest lies on the deck behind the shorts, low enough to leave the
    // snout clear against the backdrop.
    r.waist = { x: -13.1, y: -3.4 };
    r.lean = -1.62;
    r.stretch = 1.3;
    r.deck = true;
    // The head takes up all the height there is, so nothing can sit on top
    // of it: the one ear that shows is tucked down behind it, there is no
    // dome, and the cap lies back from there on the deck, its visor turned
    // away out of sight (standing up off his head it read as a loop of
    // ribbon).
    r.head = { x: -65.5, y: -27 + w * 0.5 };
    r.tilt = -0.16;
    r.earA = r.earB = { x: -19.7, y: -14.8 };
    r.dome = false;
    r.bill = false;
    r.capAt = { x: -24.5, y: 4.5 };
    r.capTilt = -0.343 + 0.02 * w;
    r.capSq = 0.78;
    r.capRim = true;
    finish(r);
    // The far leg starts higher in the shorts and arches over the lead one;
    // its shoe is hidden behind the lead shoe. It comes down well inside
    // that shoe's outline: two black edges that only just touch leave a
    // hairline of paper between them.
    r.footF = r.footB = { x: 65, y: -13 + w * 0.5, a: -1.2 };
    r.kneeF = { x: 0, y: 3 };
    r.hipB = { x: 18, y: -40 };
    r.kneeB = { x: 10, y: -33 };
    // The far arm comes out from under his head to the cap, low enough to
    // take in the cap's lower corner. The near arm stays out of sight
    // behind him.
    r.shB = { x: -72, y: -10 };
    r.handB = { x: -103.5, y: -9 + w * 0.5 };
    r.elbowB = { x: 0, y: 1.5 };
    r.capHand = true;
    r.shF = r.handF = { x: -57.5, y: -16 };
    r.elbowF = { x: 0, y: 0 };
    // He sits on his tail.
    r.tailAng = -0.05;
    r.tailLen = 30;
    r.tailCurl = 0.25;
    r.shadowX = -22;
    r.shadowW = 98;
    return r;
  },

  // A feet-first stomp plunge: stretched straight, legs together and
  // pointed down, arms thrown up, cap lifting off.
  dive(s, t) {
    const r = rigBase();
    const w = Math.sin(t * 40);
    r.sq = 1.08;
    r.py = -58 - LIFT;
    r.lean = -0.03;
    r.tilt = 0.17;
    r.footF = { x: 3, y: -13, a: 0.6 };
    r.kneeF = { x: 1, y: 0 };
    r.footB = { x: -7, y: -18, a: 0.72 };
    r.kneeB = { x: -1, y: 0 };
    finish(r);
    armUp(r, 30 + w, -0.36);
    r.handB = { x: -47, y: -172 - w };
    r.elbowB = { x: -11, y: 3 };
    r.tailAng = 1.15;
    r.tailLen = 48;
    r.tailWave = 0.1 * w;
    r.tailCurl = 0.5;
    r.capUp = 10 + w;
    r.capTilt = -0.06;
    return r;
  },
};

// ---------------------------------------------------------------- parts

// Outlines of the fixed parts, built once on first use.
let PARTS = null;
function parts() {
  if (PARTS) return PARTS;
  const P = {};
  // Points given along an axis through (x0, y0) at angle a, in head space.
  const at = (x0, y0, a, pts) => pts.map(([u, v]) => [x0 + u * Math.cos(a) - v * Math.sin(a), y0 + u * Math.sin(a) + v * Math.cos(a)]);

  // Big round shoe. Origin: the sole under the ankle; the toe points +x.
  const shoe = new Path2D();
  shoe.moveTo(-7, 0);
  shoe.bezierCurveTo(-13, 0, -14, -8, -11.5, -12);
  shoe.bezierCurveTo(-9.5, -16, -4, -18, 1, -17.5);
  shoe.bezierCurveTo(5, -17, 8, -16.5, 11, -17.5);
  shoe.bezierCurveTo(16, -22.5, 29.5, -22.5, 32.5, -13.5);
  shoe.bezierCurveTo(34.5, -6.5, 31.5, -1.5, 25, -1.2);
  shoe.quadraticCurveTo(9, 1.5, -7, 0);
  shoe.closePath();
  P.shoe = shoe;
  const cuff = new Path2D();
  cuff.ellipse(-1.5, -17, 7.2, 3.3, -0.08, 0, TAU);
  P.cuff = cuff;

  // Bare mitten hand. Origin: the wrist; the fingers point +x, thumb up.
  const hand = new Path2D();
  hand.ellipse(5.5, 0, 11.5, 9.4, 0, 0, TAU);
  hand.moveTo(4.8, -8.8);
  hand.ellipse(0.8, -8.8, 4, 5.8, -0.5, 0, TAU);
  P.hand = hand;

  // Pear-shaped torso and the shorts. Origin: the pelvis.
  const torso = new Path2D();
  torso.moveTo(0, -58);
  torso.bezierCurveTo(12.5, -58, 18.5, -40, 18.5, -24);
  torso.lineTo(-18.5, -24);
  torso.bezierCurveTo(-18.5, -40, -12.5, -58, 0, -58);
  torso.closePath();
  P.torso = torso;
  const shorts = new Path2D();
  shorts.moveTo(-18.5, -27);
  shorts.bezierCurveTo(-8, -31.5, 9, -31.5, 19.5, -27);
  shorts.bezierCurveTo(26.5, -17.5, 25.5, -3, 18.5, 1.5);
  shorts.bezierCurveTo(14, 4.5, 6.5, 4.5, 1.5, 2.5);
  shorts.bezierCurveTo(-3.5, 4.5, -11, 4.5, -15.5, 1.5);
  shorts.bezierCurveTo(-24, -3, -26.5, -17.5, -18.5, -27);
  shorts.closePath();
  P.shorts = shorts;
  const buttons = new Path2D();
  // Two big oval buttons, half a button apart, the front one lower down
  // the curve of the belly.
  for (const [x, y] of [[-2.5, -18.8], [14.8, -13.6]]) {
    buttons.moveTo(x + 5 * Math.cos(0.25), y + 5 * Math.sin(0.25));
    buttons.ellipse(x, y, 5, 4.4, 0.25, 0, TAU);
  }
  P.buttons = buttons;

  // Face mask in 3/4 view. Origin: the centre of the round black head, a
  // circle of radius 26. As in the 1928 frame the face is one big rounded
  // shape that sits forward of the head: a high forehead that meets the
  // visor, the eyes on its front, a short deep snout under the nose, a big
  // round lower jaw and a round cheek that bulges out at the lower back.
  const mask = new Path2D();
  mask.moveTo(14, 31);                                        // chin
  mask.bezierCurveTo(6.6, 31.3, 0.35, 29, -6.2, 25);          // under the cheek
  mask.bezierCurveTo(-11.8, 21.6, -14.8, 15.6, -14.3, 9.6);   // back of the round cheek
  mask.bezierCurveTo(-13.8, 3.6, -8.8, -1.6, -2.8, -1.9);     // its top, under the head
  mask.bezierCurveTo(-0.4, -2, 1.8, -2.4, 2.8, -3.8);         // into the corner
  mask.bezierCurveTo(3.8, -8.5, 1.6, -12.5, 2, -16.2);        // back edge of the face
  mask.bezierCurveTo(2.4, -19.4, 4.8, -20.6, 8.5, -20.9);
  mask.bezierCurveTo(13.5, -21.3, 19, -22.4, 23.8, -22.4);    // forehead, under the visor
  mask.bezierCurveTo(26.8, -22.4, 28.4, -20.4, 30.2, -20.3);  // over the near eye
  mask.bezierCurveTo(32.2, -20.2, 33.6, -19.2, 34.7, -18.4);  // dip between the eyes
  mask.bezierCurveTo(35.7, -19.6, 37.3, -19.6, 39.1, -19.5);  // over the far eye, close round it
  mask.bezierCurveTo(42.1, -19.4, 44.2, -16.2, 44, -11.6);    // down its front, close by it,
  mask.bezierCurveTo(43.8, -7.4, 43.4, -3.2, 45.6, -2.4);     // into a notch under it,
  mask.bezierCurveTo(47.4, -1.8, 49.8, -1.2, 53, 0);          // then up into the nose
  mask.bezierCurveTo(54.8, 1, 56.2, 1.8, 55.8, 4.2);          // round tip of the snout
  mask.bezierCurveTo(55.2, 7.8, 50.8, 11, 45, 13.2);          // its deep underside: the top lip
  mask.bezierCurveTo(41.5, 14.4, 38.6, 15, 37, 15.8);         // into the corner of the mouth
  mask.bezierCurveTo(37.8, 18.6, 38, 24.4, 35.6, 27.6);       // big round lower jaw
  mask.bezierCurveTo(32.8, 31, 25, 31.2, 14, 31);             // chin
  mask.closePath();
  P.mask = mask;

  // Pie-cut eyes: narrow ovals leaning back, set high and close, a wedge
  // sliced out of the upper front of each (its angles make up for the lean,
  // so the cut still opens at the upper front). Shocked, the same solid
  // eyes open wider and longer, with a narrower cut; they grow downward,
  // which keeps the far one clear of the outline over it.
  const pie = ([cx, cy, rx, ry], a0 = -0.32, a1 = -1.4) => {
    const p = new Path2D();
    p.moveTo(cx + 0.6, cy - ry * 0.08);
    p.ellipse(cx, cy, rx, ry, EYE_LEAN, a0, a1 + TAU);
    p.closePath();
    return p;
  };
  P.eyeA = pie(EYE_A);
  P.eyeB = pie(EYE_B);
  const wide = ([cx, cy, rx, ry]) => pie([cx, cy + 0.5, rx + 1, ry + 1.6], -0.55, -1.15);
  P.shockA = wide(EYE_A);
  P.shockB = wide(EYE_B);

  // The big open laugh from the 1928 film: a deep mouth under the snout
  // over a white lower lip, its top edge the smile line that curls up into
  // the round cheek. At the front it opens right to the outline, in the
  // corner between the snout and the jaw. A big light tongue fills its lower
  // front, leaving a dark crescent under the top lip and a dark back corner.
  const grin = new Path2D();
  grin.moveTo(37, 15.8);
  grin.bezierCurveTo(29, 17.2, 15, 15.4, 6.6, 8.6);           // top lip, back to the cheek
  grin.bezierCurveTo(7.8, 18, 12.5, 26.4, 20.5, 26.6);        // deep round back of the mouth
  grin.bezierCurveTo(28, 26.8, 33.4, 22.6, 37.6, 17.8);       // lower lip, rising to the front
  grin.closePath();
  P.grin = grin;
  const tongue = new Path2D();
  tongue.ellipse(24, 24.6, 11.5, 5.3, -0.04, 0, TAU);
  P.tongue = tongue;
  // The groove down the middle of the tongue.
  const groove = new Path2D();
  groove.moveTo(27.2, 19.4);
  groove.quadraticCurveTo(27.4, 21.6, 28.4, 23.2);
  P.groove = groove;

  // Big black bean of a nose, tipped well up, built along its own axis:
  // fuller at the tip, with a slight waist underneath.
  const [n0, n1, n2, n3, n4, n5, n6, n7, n8, n9, n10, n11, n12, n13, n14, n15] = at(NOSE.x, NOSE.y, NOSE.a, [
    [-NOSE.rx, 0.3], [-NOSE.rx, -4.4], [-5, -NOSE.ry], [0.6, -NOSE.ry],
    [6.6, -NOSE.ry], [NOSE.rx, -4.6], [NOSE.rx, -0.2],
    [NOSE.rx, 4.4], [6.8, 6.4], [2, 5.6],
    [-1.2, 5.1], [-3.5, 4.4], [-6.2, 4.6],
    [-8.8, 4.8], [-NOSE.rx + 0.1, 3.2], [-NOSE.rx, 0.3],
  ]);
  const nose = new Path2D();
  nose.moveTo(...n0);
  nose.bezierCurveTo(...n1, ...n2, ...n3);
  nose.bezierCurveTo(...n4, ...n5, ...n6);
  nose.bezierCurveTo(...n7, ...n8, ...n9);
  nose.bezierCurveTo(...n10, ...n11, ...n12);
  nose.bezierCurveTo(...n13, ...n14, ...n15);
  nose.closePath();
  P.nose = nose;

  // Tall white pilot's cap, worn tipped well back (drawCap turns it).
  // Origin: the middle of the crown's base, on his head; the crown rises
  // along -y. As in the 1928 frame it is a white stovepipe, white right down
  // to its base: parallel sides, its top and base cut a little across (the
  // front corners sit lower), round top corners.
  const crown = new Path2D();
  crown.moveTo(-11, -20);
  crown.arcTo(-11, -42.1, 11, -37.6, 4.5);
  crown.arcTo(11, -37.6, 11, 2.7, 3.5);
  crown.arcTo(11, 2.7, -11, -2.7, 1.2);
  crown.arcTo(-11, -2.7, -11, -42.1, 1.2);
  crown.closePath();
  P.crown = crown;
  // One fold line on the crown's front, over the dome: a lens of white
  // between it and the front edge, round at its top, tapering down.
  const fold = new Path2D();
  fold.moveTo(11, -23.8);
  fold.bezierCurveTo(8.6, -26.6, 2.8, -26.4, 3, -22);
  fold.bezierCurveTo(3.2, -17, 7, -11.5, 11, -8.2);
  P.fold = fold;
  // The visor: a short, fat white bill lying on the brow in front of the
  // dome, its flat underside on the face, its top rising to a round front
  // end; its back end tucks into the corner under the crown. Drawn in head
  // space as it sits at rest, then carried into cap space so that it lifts
  // and turns with the cap.
  const c0 = Math.cos(-CAP_ROT);
  const s0 = Math.sin(-CAP_ROT);
  const cap = (x, y) => [(x - CAP_AT.x) * c0 - (y - CAP_AT.y) * s0, (x - CAP_AT.x) * s0 + (y - CAP_AT.y) * c0];
  const visor = new Path2D();
  visor.moveTo(...cap(11.3, -25.1));
  visor.bezierCurveTo(...cap(16, -30.6), ...cap(23.4, -37.8), ...cap(29.4, -38.4));
  visor.bezierCurveTo(...cap(33.6, -38.8), ...cap(35.4, -33.6), ...cap(33.8, -29.6));
  visor.bezierCurveTo(...cap(32.6, -26.4), ...cap(30.6, -24.6), ...cap(27.2, -24.5));
  visor.bezierCurveTo(...cap(21, -24.3), ...cap(15, -24.4), ...cap(11.3, -25.1));
  visor.closePath();
  P.visor = visor;

  return (PARTS = P);
}

// Pass-aware primitives. In the halo pass everything is a widened paper
// stroke (paint sets strokeStyle once for the whole pass).

// A solid ink mass with no outline of its own.
function mass(ctx, path, halo) {
  if (halo) {
    ctx.lineWidth = 2 * HALO * lw;
    ctx.stroke(path);
  } else {
    ctx.fillStyle = C.ink;
    ctx.fill(path);
  }
}

// A paper part: flat fill, one crisp shadow on the lower right, ink outline.
function light(ctx, path, halo, depth) {
  if (halo) {
    ctx.lineWidth = (OUT + 2 * HALO) * lw;
    ctx.stroke(path);
    return;
  }
  cel(ctx, path, { fill: C.paper, shade: depth ? C.silver : null, depth });
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = OUT * lw;
  ctx.stroke(path);
}

// A rubber-hose limb: a smooth curve from a to b, bowed sideways by `bend`.
function hose(ctx, a, b, bend, width, halo) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo((a.x + b.x) / 2 + bend.x, (a.y + b.y) / 2 + bend.y, b.x, b.y);
  if (!halo) ctx.strokeStyle = C.ink;
  ctx.lineWidth = halo ? width + 2 * HALO : width;
  ctx.stroke();
}

// Where the leg meets the shoe: the middle of the cuff.
function ankle(foot) {
  return { x: foot.x + Math.sin(foot.a) * ANKLE, y: foot.y - Math.cos(foot.a) * ANKLE };
}

function drawShoe(ctx, foot, halo) {
  const P = parts();
  ctx.save();
  ctx.translate(foot.x, foot.y);
  ctx.rotate(foot.a);
  light(ctx, P.shoe, halo, 5.5);
  if (!halo) {
    ctx.fillStyle = C.paper;
    ctx.fill(P.cuff);
    ctx.lineWidth = DETAIL;
    ctx.stroke(P.cuff);
  }
  ctx.restore();
}

function drawHand(ctx, from, hand, bend, halo) {
  // The hand follows the end of the forearm.
  const cx = (from.x + hand.x) / 2 + bend.x;
  const cy = (from.y + hand.y) / 2 + bend.y;
  const ang = Math.atan2(hand.y - cy, hand.x - cx);
  ctx.save();
  ctx.translate(hand.x, hand.y);
  ctx.rotate(ang);
  if (Math.cos(ang) < 0) ctx.scale(1, -1); // thumb stays on the upper side
  mass(ctx, parts().hand, halo);
  ctx.restore();
}

// Thin tail: sags out of the shorts, then hooks up at the tip. `tailAng`
// turns it from straight back (0) toward straight up (PI / 2).
function drawTail(ctx, r, halo) {
  const L = r.tailLen;
  const w = r.tailWave;
  const k = r.tailCurl;
  const dx = -Math.cos(r.tailAng);
  const dy = -Math.sin(r.tailAng);
  const X = (u, v) => r.tailRoot.x + L * (u * dx - v * dy);
  const Y = (u, v) => r.tailRoot.y + L * (u * dy + v * dx);
  ctx.beginPath();
  ctx.moveTo(X(0, 0), Y(0, 0));
  ctx.bezierCurveTo(X(0.4, -0.15), Y(0.4, -0.15), X(0.55, 0.34 * k + w), Y(0.55, 0.34 * k + w), X(0.78, 0.42 * k + w), Y(0.78, 0.42 * k + w));
  ctx.quadraticCurveTo(X(1.0, 0.5 * k + w), Y(1.0, 0.5 * k + w), X(0.96, 0.76 * k + w * 1.5), Y(0.96, 0.76 * k + w * 1.5));
  if (!halo) ctx.strokeStyle = C.ink;
  ctx.lineWidth = halo ? TAIL + 2 * HALO : TAIL;
  ctx.stroke();
}

function drawBody(ctx, r, halo) {
  const P = parts();
  ctx.save();
  ctx.translate(r.px, r.py);
  // The torso: pinned to the shorts by its base, and stretched from there,
  // so its base always stays tucked under the waistband.
  ctx.save();
  if (r.deck) {
    // Lying down: nothing of it shows below the ground line.
    ctx.beginPath();
    ctx.rect(-1000 - r.px, -1000 - r.py, 2000, 1000);
    ctx.clip();
  }
  if (r.hip === null) ctx.rotate(r.lean);
  else {
    ctx.rotate(r.hip);
    ctx.translate(r.waist.x, r.waist.y);
    ctx.rotate(r.lean - r.hip);
    ctx.translate(0, -TORSO_BASE);
  }
  if (r.stretch !== 1) {
    ctx.translate(0, TORSO_BASE);
    ctx.scale(1, r.stretch);
    ctx.translate(0, -TORSO_BASE);
  }
  mass(ctx, P.torso, halo);
  ctx.restore();
  ctx.rotate(r.hip ?? r.lean);
  light(ctx, P.shorts, halo, 6);
  if (!halo) {
    // Two oval buttons on the front.
    ctx.lineWidth = BUTTON;
    ctx.stroke(P.buttons);
  }
  ctx.restore();
}

// Wheel of legs for the dash: three legs whirl round his hips like the
// spokes of a wheel, each with a big shoe on the rim, over a flat blur. An
// ink speed arc trails each shoe round the rim. It turns the way a foot
// does: back along the ground and forward over the top.
const WHEEL_R = 34;     // hub to the soles
const WHEEL_SHOE = 0.9; // three whirling shoes just fit round the rim
function drawWheel(ctx, r, halo) {
  const P = parts();
  const cx = r.px - 2;
  const cy = -WHEEL_R - 3; // clear of the ground: the toes swing lower than the soles
  const reach = WHEEL_R - 17 * WHEEL_SHOE; // hub to ankle

  // The blur: one flat disc inside the ring of shoes.
  ctx.beginPath();
  ctx.arc(cx, cy, WHEEL_R - 6, 0, TAU);
  if (halo) {
    ctx.lineWidth = 2 * HALO;
    ctx.stroke();
  } else {
    ctx.fillStyle = C.silver;
    ctx.fill();
  }

  for (let i = 0; i < 3; i++) {
    // Angle round the wheel, clockwise from the bottom.
    const a = r.spin + (i * TAU) / 3;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    // The speed arc: along the path of the soles, from just behind the toe.
    // Only below him: higher up it would run along the edge of his shorts.
    const mid = a - 1.02 - TAU * Math.round((a - 1.02) / TAU);
    const from = Math.max(mid - 0.4, -1.3);
    const to = Math.min(mid + 0.4, 1.3);
    if (to - from > 0.55) {
      ctx.beginPath();
      ctx.arc(cx, cy, WHEEL_R, from + PI / 2, to + PI / 2);
      if (!halo) ctx.strokeStyle = C.ink;
      ctx.lineWidth = halo ? DETAIL + 2 * HALO : DETAIL;
      ctx.stroke();
    }
    // The leg: a hose from the hip, bent the way the wheel turns.
    hose(ctx, { x: cx, y: cy }, { x: cx - sin * reach, y: cy + cos * reach },
      { x: -Math.sin(a + 1.1) * reach * 0.28, y: Math.cos(a + 1.1) * reach * 0.28 }, LEG, halo);
  }
  for (let i = 0; i < 3; i++) {
    const a = r.spin + (i * TAU) / 3;
    ctx.save();
    ctx.translate(cx - Math.sin(a) * WHEEL_R, cy + Math.cos(a) * WHEEL_R);
    ctx.rotate(a);
    ctx.scale(WHEEL_SHOE, WHEEL_SHOE);
    ctx.translate(-9, 0);
    // Like light(), with the line widths the scale takes away put back.
    if (halo) {
      ctx.lineWidth = (OUT + 2 * HALO) / WHEEL_SHOE;
      ctx.stroke(P.shoe);
    } else {
      cel(ctx, P.shoe, { fill: C.paper, shade: C.silver, depth: 5 });
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = OUT / WHEEL_SHOE;
      ctx.stroke(P.shoe);
    }
    ctx.restore();
  }
}

function drawCap(ctx, r, halo) {
  const P = parts();
  ctx.save();
  ctx.translate(r.capAt.x, r.capAt.y);
  ctx.rotate(CAP_ROT + r.capTilt);
  ctx.translate(0, -r.capUp);
  // capSq squashes the crown only (it lies back in the slide); the visor
  // would be left a white sliver.
  ctx.save();
  ctx.scale(1, r.capSq);
  light(ctx, P.crown, halo, 7.5);
  if (!halo) {
    ctx.lineWidth = DETAIL * lw;
    ctx.stroke(P.fold);
  }
  ctx.restore();
  if (r.bill) light(ctx, P.visor, halo, 0);
  ctx.restore();
}

// Outline of the cranium, the dome on top of it and both ears, as the
// current path. The cranium has a low brow in front, under the cap's visor:
// whatever shows between the visor and the face is black head, never a
// sliver of the paper rim.
function skull(ctx, r) {
  ctx.beginPath();
  ctx.arc(r.earA.x, r.earA.y, 15.5, 0, TAU);
  ctx.moveTo(r.earB.x + 15.5, r.earB.y);
  ctx.arc(r.earB.x, r.earB.y, 15.5, 0, TAU);
  ctx.moveTo(26, 0);
  ctx.arc(0, 0, 26, 0, TAU);
  ctx.moveTo(25, -21);
  ctx.ellipse(14, -21.5, 11, 5.5, -0.12, 0, TAU);
  if (r.dome) {
    ctx.moveTo(DOME.x + DOME.r, DOME.y);
    ctx.arc(DOME.x, DOME.y, DOME.r, 0, TAU);
  }
}

function drawHead(ctx, r, s, t, halo) {
  const P = parts();
  ctx.save();
  ctx.translate(r.head.x, r.head.y);
  ctx.rotate(r.tilt);
  ctx.scale(HEAD_K, HEAD_K);
  lw = 1 / HEAD_K;

  // Big round ears and the cranium: one ink mass.
  skull(ctx, r);
  if (halo) {
    ctx.lineWidth = 2 * HALO * lw;
    ctx.stroke();
    ctx.lineWidth = (2 * OUT + 2 * HALO) * lw;
    ctx.stroke(P.mask);
    if (r.face === "grin" && !(s.whistle > 0)) {
      ctx.lineWidth = (DETAIL + 2 * HALO) * lw;
      ctx.stroke(P.grin);
    }
    ctx.lineWidth = 2 * HALO * lw;
    ctx.stroke(P.nose);
    drawCap(ctx, r, true);
    ctx.restore();
    lw = 1;
    return;
  }
  ctx.fillStyle = C.ink;
  ctx.fill();

  // The nose keeps its paper rim where it lies over his own black body,
  // so it never melts into it.
  if (r.rim) {
    ctx.strokeStyle = C.paper;
    ctx.lineWidth = 2 * HALO * lw;
    ctx.stroke(P.nose);
  }

  // Face mask: stroked from behind, so the 4 px outline sits outside the
  // white and only shows where the face breaks the silhouette.
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2 * OUT * lw;
  ctx.stroke(P.mask);
  ctx.fillStyle = C.paper;
  ctx.fill(P.mask);

  const whistle = s.whistle ?? 0;
  const shock = r.face === "shock";

  // Eyes.
  ctx.fillStyle = C.ink;
  if (shock) {
    // Wide open: the same solid pie-cut eyes, bigger.
    ctx.fill(P.shockA);
    ctx.fill(P.shockB);
  } else if (((t * 0.7 + 1.3) % 3.1) < 0.09) {
    // Blink: each eye shut to a smiling curve across its lower half, leaning
    // with the eye.
    ctx.lineWidth = DETAIL * lw;
    const c = Math.cos(EYE_LEAN);
    const sn = Math.sin(EYE_LEAN);
    ctx.beginPath();
    for (const [ex, ey, rx] of [EYE_A, EYE_B]) {
      const at = (u, v) => [ex + u * c - v * sn, ey + u * sn + v * c];
      ctx.moveTo(...at(-rx - 0.6, 0.9));
      ctx.quadraticCurveTo(...at(0, 5.4), ...at(rx + 0.6, 0.9));
    }
    ctx.stroke();
  } else {
    ctx.fill(P.eyeA);
    ctx.fill(P.eyeB);
  }

  // Mouth and cheek. The smile line ends in a short upturned hook at the
  // back corner of the mouth, curling up into the round cheek.
  ctx.lineWidth = DETAIL * lw;
  const cheek = () => {
    ctx.beginPath();
    ctx.moveTo(6.6, 8.6);
    ctx.quadraticCurveTo(2.2, 7.8, 3.2, 2.2);
    ctx.stroke();
  };
  if (whistle > 0) {
    // Puckered lips pushed out under the snout, and the crease of a
    // puffed-out cheek behind them.
    ctx.beginPath();
    ctx.ellipse(39.5, 16.5, 6, 5.4, -0.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = C.paper;
    ctx.beginPath();
    ctx.ellipse(41.2, 16.8, 2.3, 2, -0.2, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(28, 7.5);
    ctx.quadraticCurveTo(23, 14, 27.5, 20.5);
    ctx.stroke();
  } else if (shock) {
    // A round "oh!" in the middle of the lower face.
    ctx.beginPath();
    ctx.ellipse(23, 16.5, 5.4, 6.8, 0.1, 0, TAU);
    ctx.fill();
  } else if (r.face === "smile") {
    // Closed, easy smile along the line of the open grin's top lip.
    ctx.beginPath();
    ctx.moveTo(37, 15.6);
    ctx.bezierCurveTo(30, 18.8, 15.5, 17.6, 6.6, 8.6);
    ctx.stroke();
    cheek();
  } else {
    ctx.fill(P.grin);
    ctx.save();
    ctx.clip(P.grin);
    // The tongue fills the bottom front of the mouth, down to the lip.
    ctx.fillStyle = C.silver;
    ctx.fill(P.tongue);
    ctx.stroke(P.groove);
    ctx.restore();
    ctx.stroke(P.grin);
    cheek();
  }

  ctx.fillStyle = C.ink;
  ctx.fill(P.nose);
  // One small highlight on its upper left, along the bean.
  const hc = Math.cos(NOSE.a);
  const hs = Math.sin(NOSE.a);
  ctx.fillStyle = C.paper;
  ctx.beginPath();
  ctx.ellipse(NOSE.x + 1.5 * hc + 3.6 * hs, NOSE.y + 1.5 * hs - 3.6 * hc, 3.4, 1.8, NOSE.a, 0, TAU);
  ctx.fill();

  // A cap that has tipped back over his head keeps its paper rim there, so
  // that its ink outline does not melt into the black head.
  if (r.capRim && r.rim) {
    ctx.save();
    skull(ctx, r);
    ctx.clip();
    ctx.strokeStyle = C.paper;
    drawCap(ctx, r, true);
    ctx.restore();
  }
  drawCap(ctx, r, false);
  ctx.restore();
  lw = 1;
}

// The whole figure, back to front. halo = true strokes the same parts wide
// in paper instead.
function figure(ctx, r, s, halo) {
  const t = s.t ?? 0;

  // Far arm, far leg, tail. A hand that grips something in front of his
  // head (his cap in the slide, the hook he hangs from) comes last instead.
  const farHandLast = r.capHand || r.handsOver;
  hose(ctx, r.shB, r.handB, r.elbowB, ARM, halo);
  if (!farHandLast) drawHand(ctx, r.shB, r.handB, r.elbowB, halo);
  if (r.wheel) {
    drawTail(ctx, r, halo);
    drawWheel(ctx, r, halo);
  } else {
    hose(ctx, r.hipB, ankle(r.footB), r.kneeB, LEG, halo);
    drawShoe(ctx, r.footB, halo);
    drawTail(ctx, r, halo);
    hose(ctx, r.hipF, ankle(r.footF), r.kneeF, LEG, halo);
  }
  // The near arm also tucks behind the body and the head, so a hand never
  // covers the buttons or the face: hands only show where they stick out.
  hose(ctx, r.shF, r.handF, r.elbowF, ARM, halo);
  if (!r.handsOver) drawHand(ctx, r.shF, r.handF, r.elbowF, halo);
  // Both legs come out from under the shorts.
  drawBody(ctx, r, halo);
  if (!r.wheel) drawShoe(ctx, r.footF, halo);
  drawHead(ctx, r, s, t, halo);
  if (farHandLast) drawHand(ctx, r.shB, r.handB, r.elbowB, halo);
  if (r.handsOver) drawHand(ctx, r.shF, r.handF, r.elbowF, halo);
}
