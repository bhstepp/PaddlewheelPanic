// Particles, accents and pop-up words in world space.
//
// Words about the hero (Game.heroPop and the fall words: align "right") are
// gameplay feedback, chiefly the style combo's words. They all wear one look,
// the word tag (screens/common.js) with a speech tail toward him, and a
// running combo's count on a badge. Each pops in behind his back, keeps that
// place on screen so it can be read at run speed, and is gone again in about
// half a second (an event, not a sign on the Captain's vehicle behind him).
// A newer word takes over from an older one. BOING! and POP! have accents
// of their own (below), so behind him they show only a running combo's count.
//
// Words the engine pops at a thing in the playfield (align "center": a
// barrel's POP!, a lever's CRASH!, a pickup's name, a WHAM!) are sound
// effects and labels. They are drawn as wordless cartoon accents in the
// kit's lines, at the same place and moment. A springboard's bounce gets
// one too (BOING: three speed arcs fanning up and a squash ring), and a
// balloon's a POP: a paper starburst and three flying scraps. None lands
// on the hero: an instrument's emblem pops up over his cap, a film reel's
// behind his head, and a dash's WHAM bursts ahead of him and keeps ahead
// (he dashes faster than any burst could be left behind).
import { PALETTE as C } from "./art/palette.js";
import { TAU, noteGlyph, roundRect } from "./art/draw.js";
import { LINE, cel, ink } from "./art/ink.js";
import { POWER_NAMES, instrument } from "./entities/mechanics.js";
import { badge, reelIcon, wordTag, wordTagWidth } from "./screens/common.js";
import { CONFIG } from "./config.js";

// The accent each playfield word becomes (see accentOf).
const ACCENT_OF = new Map([
  ["POP!", "pop"],
  ["WHAM!", "wham"],
  ["FILM REEL!", "reel"],
]);
for (const [kind, name] of Object.entries(POWER_NAMES)) ACCENT_OF.set(name, `power:${kind}`);
const accentOf = (text) => ACCENT_OF.get(text) ?? (text.startsWith("CRASH!") ? "crash" : null);

// How long each accent lasts (a word lasted 0.9 s).
const ACCENT_LIFE = { boing: 0.45, pop: 0.6, wham: 0.55, crash: 0.9, reel: 0.9, power: 0.9 };
// Where accents sit from the point the engine pops them at. A pickup's
// point is at his chest or face as he takes it: an instrument's emblem
// (they all lie at running height) pops `powerUp` px higher, clear of his
// cap; a film reel's (some hang high) `reelBack` px behind and `reelUp`
// higher, behind his head, but never higher than `top` (under the HUD's
// row). No impact stroke starts within `clear` of the engine's point. A
// WHAM pops `ahead` px in front of the dashing hero.
const PLACE = { powerUp: 130, reelBack: 120, reelUp: 70, top: 100, clear: 60, ahead: 70 };

// A word tag's size, bigger as the combo builds (minSize: the least it
// shrinks to, to stay on screen; margin: what it keeps from the screen's
// left edge; nudge: how far right of its place it may then move without
// reaching his back), and its time on screen, from when it shows: it pops in
// (0.55 -> 1.15 at 0.10 s -> 1 at 0.18 s), keeps full strength to `hold`
// (a phrase longer than 10 letters a little longer: `perChar` a letter) and
// is gone `fade` later. Its record still runs 0.9 s (see pop).
const TAG = {
  size: 22, mid: 24, top: 26, spacing: 2, rise: 46, margin: 10, minSize: 18, nudge: 24,
  hold: 0.25, fade: 0.2, perChar: 0.025,
};
// A count shown alone (BOING! and POP!): a paper badge, its right end where
// the tag's would be.
const COUNT = { r: 23, size: 23 };
// A word that pops off the screen's left edge (right end left of this) is
// waiting for the camera: after a respawn it is still swinging back, and at
// a level's start he runs in from near the edge.
const EDGE = 120;
// How fast he leaves such a word behind, at the least (px/s): most of the
// slowest zone's start speed.
const RUN_MIN = 0.8 * Math.min(...Object.values(CONFIG.zoneSpeed).map((s) => s[0]));

export class FX {
  constructor() {
    this.parts = [];
    this.pops = [];
    this.rings = [];
    this.accents = [];
    this.lastDust = null;
  }

  reset() {
    this.parts = [];
    this.pops = [];
    this.rings = [];
    this.accents = [];
    this.lastDust = null;
  }

  splash(x, size = 1) {
    for (let i = 0; i < 16 * size; i++) {
      this.parts.push({
        kind: "drop", x: x + (Math.random() - 0.5) * 40, y: CONFIG.waterY,
        vx: (Math.random() - 0.5) * 260, vy: -250 - Math.random() * 420 * size,
        r: 4 + Math.random() * 6, life: 0, max: 0.9, g: 1400,
      });
    }
    this.rings.push({ x, y: CONFIG.waterY + 6, r: 10, life: 0, max: 0.7, kind: "ripple" });
  }

  splinters(x, y, quiet = false) {
    // A balloon (quiet: its bounce says POP! behind the hero) just bursts;
    // a barrel flies apart into staves as well.
    for (let i = 0; i < (quiet ? 0 : 14); i++) {
      this.parts.push({
        kind: "splinter", x, y, vx: (Math.random() - 0.5) * 520, vy: -200 - Math.random() * 380,
        r: 6 + Math.random() * 10, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 20,
        life: 0, max: 1.1, g: 1500,
      });
    }
    // The POP accent: a barrel's just above it, where its word was; a
    // balloon's at its middle.
    if (quiet) this.accent("pop", x, y + 10);
    else this.pop(x, y - 30, "POP!");
  }

  debris(x, y) {
    for (let i = 0; i < 16; i++) {
      this.parts.push({
        kind: "rock", x: x + (Math.random() - 0.5) * 60, y, vx: (Math.random() - 0.5) * 360, vy: -150 - Math.random() * 300,
        r: 4 + Math.random() * 8, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 12, life: 0, max: 1.2, g: 1600,
      });
    }
    this.dust(x, y);
  }

  shockwave(x, y) {
    this.rings.push({ x, y, r: 20, life: 0, max: 0.6, kind: "shock" });
    this.rings.push({ x, y, r: 10, life: -0.08, max: 0.6, kind: "shock" });
  }

  bubble(x, y) {
    this.rings.push({ x, y, r: 60, life: 0, max: 0.9, kind: "bubble" });
  }

  glideTrail(x, y) {
    if (Math.random() < 0.3) this.parts.push({ kind: "dust", x: x - 20, y, vx: -60, vy: 20, r: 3, life: 0, max: 0.5, g: 0 });
  }

  // Dust kicked up behind a slide (called once a frame while he slides).
  slideTrail(x, y) {
    if (Math.random() < 0.45) {
      this.parts.push({
        kind: "dust", x: x + (Math.random() - 0.5) * 16, y: y - 6, vx: -90 - Math.random() * 60, vy: -20 - Math.random() * 40,
        r: 3 + Math.random() * 3, life: 0, max: 0.35, g: 0,
      });
    }
  }

  // A puff of dust; size scales the cloud (a landing from a dive is bigger).
  dust(x, y, size = 1) {
    this.lastDust = { x, y };
    for (let i = 0; i < 6 * size; i++) {
      this.parts.push({
        kind: "dust", x: x + (Math.random() - 0.5) * 30 * size, y: y - 4, vx: (Math.random() - 0.5) * 140 * size, vy: -30 - Math.random() * 50 * size,
        r: 4 + Math.random() * 4, life: 0, max: 0.4, g: 0,
      });
    }
  }

  sparkle(x, y) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      this.parts.push({ kind: "spark", x, y, vx: Math.cos(a) * 180, vy: Math.sin(a) * 180, r: 4, life: 0, max: 0.35, g: 0 });
    }
  }

  whistle(x, y) {
    this.rings.push({ x, y, r: 12, life: 0, max: 0.55, kind: "whistle" });
    for (let i = 0; i < 3; i++) {
      this.parts.push({ kind: "note", x, y, vx: 120 + i * 60, vy: -120 - i * 50, r: 18, rot: 0, vr: 2, life: -i * 0.06, max: 0.9, g: 0 });
    }
  }

  // A rising word. align "right" puts its right end at x (words about the
  // hero go behind his back; see Game.heroPop). A word popped at a thing in
  // the playfield becomes its accent instead.
  pop(x, y, text, align = "center") {
    const kind = align === "center" ? accentOf(text) : null;
    if (kind) {
      this.accent(kind, x, y);
      return;
    }
    const hero = align === "right";
    // A bounce off a springboard (or a stunned critter) puffs dust at the
    // pad and then says BOING!: the BOING accent goes where the dust went.
    if (hero && text.startsWith("BOING!") && this.lastDust) this.accent("boing", this.lastDust.x, this.lastDust.y - 6);
    // A newer word about the hero takes over: older ones clear out fast.
    if (hero) for (const p of this.pops) if (p.align === "right") p.max = Math.min(p.max, p.life + 0.12);
    // BOING! and POP! (springs, stunned critters, balloons, whistled
    // barrels) have their accents where it happened: behind the hero they
    // show only a running combo's count.
    const countOnly = hero && /^(BOING|POP)!/.test(text);
    this.pops.push({ x, y, text, align, life: 0, max: 0.9, countOnly });
  }

  // A wordless accent (see the top of this file) for the point (x, y).
  accent(kind, x, y) {
    const base = kind.startsWith("power:") ? "power" : kind;
    if (base === "wham") x += PLACE.ahead;
    const seed = Math.random() * 1000;
    const frags = [];
    if (base === "pop") {
      for (const a of [-2.45, -1.2, -0.35]) {
        const b = a + (Math.random() - 0.5) * 0.3;
        const v = 250 + Math.random() * 90;
        frags.push({ vx: Math.cos(b) * v, vy: Math.sin(b) * v, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 14 });
      }
    }
    this.accents.push({ kind, base, x, y, life: 0, max: ACCENT_LIFE[base], seed, frags });
  }

  update(dt) {
    for (const p of this.parts) {
      p.life += dt;
      if (p.life < 0) continue;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.vr) p.rot += p.vr * dt;
    }
    this.parts = this.parts.filter((p) => p.life < p.max && !(p.kind === "drop" && p.y > CONFIG.waterY + 30 && p.vy > 0));
    for (const r of this.rings) r.life += dt;
    this.rings = this.rings.filter((r) => r.life < r.max);
    for (const p of this.pops) p.life += dt;
    this.pops = this.pops.filter((p) => p.life < p.max);
    for (const a of this.accents) a.life += dt;
    this.accents = this.accents.filter((a) => a.life < a.max);
    this.lastDust = null;
  }

  draw(ctx) {
    for (const r of this.rings) {
      if (r.life < 0) continue;
      const k = r.life / r.max;
      if (r.kind === "shock" || r.kind === "bubble") {
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = r.kind === "shock" ? C.ink : C.paper;
        ctx.lineWidth = r.kind === "shock" ? 5 : 4;
        ctx.beginPath();
        if (r.kind === "shock") ctx.ellipse(r.x, r.y, r.r + k * 520, 20 + k * 90, 0, 0, TAU);
        else ctx.arc(r.x, r.y - k * 40, r.r * (0.8 + k * 0.4), 0, TAU);
        ctx.stroke();
        continue;
      }
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = r.kind === "whistle" ? C.ink : C.paper;
      ctx.lineWidth = r.kind === "whistle" ? 4 : 3;
      ctx.beginPath();
      if (r.kind === "whistle") {
        for (let i = 0; i < 3; i++) {
          const rr = r.r + k * 260 - i * 40;
          if (rr > 0) {
            ctx.moveTo(r.x + Math.cos(-0.6) * rr, r.y + Math.sin(-0.6) * rr);
            ctx.arc(r.x, r.y, rr, -0.6, 0.6);
          }
        }
      } else {
        ctx.ellipse(r.x, r.y, r.r + k * 70, 6 + k * 8, 0, 0, TAU);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const p of this.parts) {
      if (p.life < 0) continue;
      const a = 1 - p.life / p.max;
      ctx.globalAlpha = Math.min(1, a * 1.5);
      if (p.kind === "drop") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, TAU);
        ctx.fillStyle = C.paper;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.ink;
        ctx.stroke();
      } else if (p.kind === "rock") {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(-p.r, 0);
        ctx.lineTo(-p.r * 0.3, -p.r * 0.8);
        ctx.lineTo(p.r * 0.8, -p.r * 0.4);
        ctx.lineTo(p.r * 0.6, p.r * 0.6);
        ctx.closePath();
        ctx.fillStyle = C.ash;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.ink;
        ctx.stroke();
        ctx.restore();
      } else if (p.kind === "splinter") {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        roundRect(ctx, -p.r, -3, p.r * 2, 6, 2);
        ctx.fillStyle = C.silver;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.ink;
        ctx.stroke();
        ctx.restore();
      } else if (p.kind === "dust") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (1 + p.life * 3), 0, TAU);
        ctx.fillStyle = C.paper;
        ctx.fill();
      } else if (p.kind === "spark") {
        ctx.strokeStyle = C.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
        ctx.stroke();
      } else if (p.kind === "note") {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.sin(p.life * 10) * 0.3);
        noteGlyph(ctx, 0, 0, p.r);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    // The camera: where the screen's left edge is in the world.
    const m = ctx.getTransform();
    const camLeft = -m.e / m.a;
    for (const a of this.accents) drawAccent(ctx, a, camLeft);
    ctx.globalAlpha = 1;
    for (const p of this.pops) this.drawWord(ctx, p, camLeft);
    ctx.globalAlpha = 1;
  }

  // One word. A word about the hero keeps the place on screen where it
  // first shows (its right end at p.sx), so it can be read at run speed. One
  // that pops off the left edge (see EDGE) rides in with the world while the
  // camera swings back (its place only moves right) and shows once it is all
  // on screen. Drawing state on p: sx, ride, on (life when it showed), size,
  // spacing, rx (its right end then, at least).
  drawWord(ctx, p, camLeft) {
    const m = /^(.*?)\s*(\u00D7\d+)$/.exec(p.text);
    const word = m ? m[1] : p.text;
    const count = m ? m[2] : null;
    if (p.countOnly && !count) return; // its accent says it
    const n = count ? Number(count.slice(1)) : 1;
    const hero = p.align === "right";
    if (!hero) {
      // A word at a thing in the playfield (none is left: they are accents).
      this.drawTag(ctx, p, p.x, word, count, n, p.life, "center");
      return;
    }
    const wx = p.x - camLeft;
    if (p.sx === undefined) {
      p.sx = wx;
      p.ride = wx < EDGE;
    } else if (p.ride && wx > p.sx) {
      p.sx = wx;
    }
    if (p.on === undefined && !this.showWord(ctx, p, word, count, n, wx)) return;
    this.drawTag(ctx, p, camLeft + Math.max(p.sx, p.rx), word, count, n, p.life - p.on, "right");
  }

  // Whether a hero word can show now, and if so its look and place: at the
  // combo's size if it fits; for one that rides in, smaller once it has had
  // a moment (or the ride is over), and by 0.3 s at the least size, all on
  // screen whatever it takes.
  showWord(ctx, p, word, count, n, wx) {
    const top = n >= 8 ? TAG.top : n >= 4 ? TAG.mid : TAG.size;
    const width = (size, spacing) => (p.countOnly ? COUNT.r * 2 : wordTagWidth(ctx, word, { size, spacing, count }));
    // How far right of p.sx its right end may go: TAG.nudge (where he stands
    // to a word that keeps its place), or, while he runs away from one that
    // waits, the ground he has covered since it popped.
    const room = p.ride ? Math.max(TAG.nudge, wx - p.sx + TAG.nudge + RUN_MIN * p.life) : TAG.nudge;
    const looks = [[top, TAG.spacing]];
    if (!p.ride || p.life >= 0.12 || wx < p.sx) {
      for (let size = top; size >= TAG.minSize; size--) looks.push([size, TAG.spacing], [size, 1]);
    }
    let pick = null;
    for (const [size, spacing] of looks) {
      const need = width(size, spacing) + TAG.margin;
      if (need <= p.sx + room) {
        pick = [size, spacing, need];
        break;
      }
    }
    if (!pick && (!p.ride || p.life >= 0.3)) pick = [TAG.minSize, 1, width(TAG.minSize, 1) + TAG.margin];
    if (!pick) return false;
    [p.size, p.spacing] = pick;
    p.rx = Math.max(p.sx, pick[2]);
    // One that keeps its place shows in the frame it pops: its clock runs
    // from the pop. One that waited runs from now.
    p.on = p.ride ? p.life : 0;
    return true;
  }

  // A word's tag (or a count's badge) with its right end (align "right") or
  // middle at x, u s after it showed.
  drawTag(ctx, p, x, word, count, n, u, align) {
    // A word taken over (see pop) clears out fast; none outlives its record.
    const cut = Math.min(1, (p.max - p.life) / 0.12);
    const hold = TAG.hold + TAG.perChar * Math.max(0, [...word].length - 10);
    const alpha = Math.min(cut, u <= hold ? 1 : 1 - (u - hold) / TAG.fade);
    if (alpha <= 0) return;
    // Pop in past full size and settle; rise and slow.
    const s = u < 0.1 ? 0.55 + 0.6 * easeOut(u / 0.1) : u < 0.18 ? 1.15 - 0.15 * smooth((u - 0.1) / 0.08) : 1;
    const y = p.y - TAG.rise * easeOut(Math.min(1, u / 0.9));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    // Bigger combos tip back a touch; it all turns and grows about the
    // tag's right end, so it never reaches into his back.
    if (align === "right" && n >= 4) ctx.rotate(-0.06);
    ctx.scale(s, s);
    if (p.countOnly) badge(ctx, -COUNT.r, 0, COUNT.r, count, { size: COUNT.size });
    else wordTag(ctx, 0, 0, word, { size: p.size ?? TAG.size, spacing: p.spacing ?? TAG.spacing, align, count, tail: align === "right" });
    ctx.restore();
  }
}

// ---------------------------------------------------------------- accents

// A paper starburst with a silver cel shadow and an ink outline: n points of
// radius r (jag: how ragged the points are), turned by rot.
function burst(ctx, x, y, r, n, jag, seed, rot, line = LINE.prop) {
  const p = new Path2D();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const h = Math.abs(Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453) % 1;
    const rr = i % 2 === 0 ? r * (1 - jag * h) : r * (0.5 + 0.08 * h);
    if (i === 0) p.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else p.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  p.closePath();
  cel(ctx, p, { fill: C.paper, shade: C.silver, depth: Math.max(3, r * 0.14) });
  ink(ctx, p, line);
}

// An ink stroke with a paper casing, so it reads over dark scenery too.
function cased(ctx, trace, w) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = w + 4;
  trace();
  ctx.stroke();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = w;
  trace();
  ctx.stroke();
}

// Short impact strokes round a burst, from r0 to r1, n of them; keep(a):
// whether the stroke at angle a is drawn (all, by default).
function impact(ctx, x, y, r0, r1, n, rot, w = LINE.prop, keep = null) {
  cased(ctx, () => {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = rot + (i * TAU) / n;
      if (keep && !keep(a)) continue;
      ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    }
  }, w);
}

const easeOut = (t) => 1 - (1 - t) * (1 - t);
const smooth = (t) => t * t * (3 - 2 * t);
// 0 -> 1 with a little overshoot, over the first `d` s.
const popIn = (life, d) => {
  const t = Math.min(1, life / d);
  return t < 1 ? 0.35 + 0.65 * t + Math.sin(t * Math.PI) * 0.25 : 1;
};

function drawAccent(ctx, a, camLeft) {
  const k = a.life / a.max;
  let { x, y } = a;
  ctx.save();
  if (a.base === "boing") {
    // Three short speed arcs fanning up from the pad, and a squash ring.
    const e = easeOut(k);
    ctx.globalAlpha = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
    cased(ctx, () => {
      ctx.beginPath();
      ctx.ellipse(x, y + 2, 30 + e * 44, 6 + e * 8, 0, 0, TAU);
    }, LINE.small);
    const r0 = 34 + e * 30;
    const len = 30 * (1 - k * 0.5);
    cased(ctx, () => {
      ctx.beginPath();
      for (const ang of [-2.25, -Math.PI / 2, -0.89]) {
        // Near-radial strokes; the side ones curve a little outward.
        const bow = (ang + Math.PI / 2) * 0.16;
        ctx.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0);
        ctx.quadraticCurveTo(
          x + Math.cos(ang - bow) * (r0 + len * 0.5), y + Math.sin(ang - bow) * (r0 + len * 0.5),
          x + Math.cos(ang) * (r0 + len), y + Math.sin(ang) * (r0 + len),
        );
      }
    }, LINE.prop);
  } else if (a.base === "pop") {
    // A paper starburst that flashes out and shrinks away, and three scraps.
    const g = a.life < 0.07 ? 0.45 + (a.life / 0.07) * 0.75 : a.life < 0.2 ? 1.2 - ((a.life - 0.07) / 0.13) * 0.2 : Math.max(0, 1 - (a.life - 0.26) / 0.16);
    ctx.save();
    ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    // The scraps fly out from behind the burst's rim.
    for (const f of a.frags) {
      const t = a.life;
      const v = Math.hypot(f.vx, f.vy);
      const fx = x + (f.vx / v) * 20 + f.vx * t;
      const fy = y + (f.vy / v) * 20 + f.vy * t + 450 * t * t;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(f.rot + f.vr * t);
      const p = new Path2D();
      p.moveTo(-11, -3);
      p.quadraticCurveTo(0, -12, 12, -3);
      p.lineTo(4, 8);
      p.closePath();
      ctx.fillStyle = C.paper;
      ctx.fill(p);
      ink(ctx, p, LINE.detail);
      ctx.restore();
    }
    ctx.restore();
    if (g > 0) burst(ctx, x, y, 40 * Math.min(1.2, g), 8, 0.2, a.seed, a.seed);
  } else if (a.base === "wham" || a.base === "crash") {
    // A ragged impact burst with strokes flying off it. A WHAM keeps its
    // place on screen, ahead of the dashing hero, and its strokes fly off
    // forward, up and down, none back at him.
    const big = a.base === "crash";
    if (!big) {
      if (a.sx === undefined) a.sx = x - camLeft;
      x = camLeft + a.sx;
    }
    const r = big ? 56 : 36;
    const g = popIn(a.life, 0.1);
    ctx.globalAlpha = k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35;
    const e = easeOut(Math.min(1, a.life / 0.3));
    impact(ctx, x, y, r * (1.05 + e * 0.35), r * (1.3 + e * 0.6), big ? 7 : 5, a.seed, LINE.prop, big ? null : (an) => Math.cos(an) > -0.3);
    burst(ctx, x, y, r * g, big ? 11 : 8, 0.3, a.seed, a.seed * 0.7);
    // The heart of the blow: a small ragged ink burst.
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const an = a.seed * 1.3 + (i * Math.PI) / 7;
      const h = Math.abs(Math.sin(a.seed * 7.1 + i * 3.7) * 9137.3) % 1;
      const rr = (i % 2 === 0 ? r * (0.3 + 0.12 * h) : r * 0.15) * g;
      ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    // A pickup: its emblem pops up clear of him (see PLACE), rises as its
    // word did and fades out.
    const g = popIn(a.life, 0.14);
    const reel = a.base === "reel";
    const ex = reel ? x - PLACE.reelBack : x;
    const yy = Math.max(PLACE.top, y - (reel ? PLACE.reelUp : PLACE.powerUp) - TAG.rise * easeOut(k));
    ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    if (a.life < 0.3) {
      const e = easeOut(a.life / 0.3);
      const r0 = 30 + e * 16;
      ctx.save();
      ctx.globalAlpha *= 1 - e;
      impact(ctx, ex, yy, r0, 40 + e * 26, 8, a.seed, LINE.small, (an) => Math.hypot(ex + Math.cos(an) * r0 - x, yy + Math.sin(an) * r0 - y) >= PLACE.clear);
      ctx.restore();
    }
    ctx.translate(ex, yy);
    ctx.scale(g, g);
    if (a.base === "reel") {
      reelIcon(ctx, 0, 0, 20, { fill: C.ink, rim: C.paper, spin: a.life * 5 });
      ctx.beginPath();
      ctx.arc(0, 0, 24.4, 0, TAU);
      ctx.lineWidth = LINE.small;
      ctx.strokeStyle = C.ink;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, TAU);
      ctx.fillStyle = C.paper;
      ctx.fill();
      ctx.lineWidth = LINE.small;
      ctx.strokeStyle = C.ink;
      ctx.stroke();
      instrument(ctx, a.kind.slice(6), 0, 1, 0.82);
    }
  }
  ctx.restore();
}
