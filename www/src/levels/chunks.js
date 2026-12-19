// Level building blocks. A level can list its objects directly or as a
// sequence of chunks: ["chunkName", difficulty 0..1, options]. Chunks are
// placed left to right; every chunk starts just after a safe ledge and ends
// on one, so any sequence is playable. The daily matinee picks chunks too.
//
// Chunks are authored in time, not pixels. Every chunk runs at one speed
// (b.v, px/s): the level's speed profile ramps across the chunk list, and
// horizontal distances come from that speed and from jumps simulated with
// the game's own physics (b.sec, b.hop, b.leap, b.beat, b.cadence...), so a
// chunk plays the same at any speed. Vertical sizes stay in pixels.
//
// Fairness rules every chunk keeps at its own speed (tools/level-check.html
// measures them):
//  1. every required input has a timing window of at least 130 ms (180 ms in
//     zone 1 and in any chunk at difficulty < 0.3);
//  2. after a required landing there is at least 0.45 s of clear running
//     before the next required input, except inside a rhythmic row, where
//     the cadence is one input per 0.45-0.6 s;
//  3. a plain gap between ledges is 0.4-0.75 x b.leap wide (b.jumpGap); only
//     difficulty >= 0.7 uses the top third;
//  4. a chunk starts just after a safe ledge and ends on one;
//  5. no stretch of more than ~1.6 s with nothing to do or collect, except
//     the level's first 2.5 s and the run-out after the landing flag.
import { CONFIG } from "../config.js";
import { createHero, stepHero, startJump } from "../physics.js";

export const LEDGE_Y = 520;
const HOOK_Y = 200; // hooks hang this high: above his hand at the top of a full jump
const TAU = Math.PI * 2;

const DT = CONFIG.step;
const lerp = (a, b, t) => a + (b - a) * t;

export function smoothstep(t) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

// ---------------------------------------------------------------- jump flights

const flights = new Map();

// How long a press of `kind` is held: "tap" (a quick touch, never held),
// "full" (held for as long as it helps) or a number of seconds.
function holdOf(kind) {
  if (kind === "tap" || kind === "hop") return 0;
  if (kind === "full" || kind === "leap") return Infinity;
  return +kind;
}

/**
 * One flight of the hero, simulated step by step with physics.js itself, so
 * it always matches the game: a jump pressed on flat ground (or, with `vy`,
 * a bounce launched at vy px/s, as a spring, balloon or flipped critter
 * gives), the input held as `kind` says, ending when his feet come down
 * through `drop` px below the take-off height (negative: above it).
 * Returns { t, apex, tApex, path }: seconds in the air, highest point (px
 * above take-off) and when, and the feet height above take-off at the end of
 * every physics step until landing. He moves b.v * DT px a step meanwhile.
 * Cached; depends only on CONFIG.
 */
export function flight(kind = "full", { vy = 0, drop = 0, glide = false } = {}) {
  const key = `${kind}|${vy}|${drop}|${glide}`;
  let f = flights.get(key);
  if (f) return f;
  const hold = holdOf(kind);
  const floor = { type: "dock", x: -1e9, y: 0, w: 2e9, h: 1000, solid: "full", safe: true, dx: 0, dy: 0 };
  const h = createHero(0, 0);
  if (glide) h.power = { kind: "trombone", t: Infinity, uses: 1 }; // held on the way down: a glide
  if (vy) startJump(h, {}, vy);
  else {
    h.ground = floor;
    h.buffer = CONFIG.jumpBuffer;
  }
  const path = [];
  let apex = 0;
  let tApex = 0;
  for (let n = 0; n < 2000; n++) {
    // Only the take-off step stands on the floor; the flight then ends at `drop`.
    stepHero(h, DT, n * DT < hold, n === 0 && !vy ? [floor] : [], 0, {});
    if (n > 0 && h.vy >= 0 && h.y >= drop) {
      f = { t: n * DT, apex, tApex, path };
      break;
    }
    path.push(-h.y);
    if (-h.y > apex) {
      apex = -h.y;
      tApex = (n + 1) * DT;
    }
  }
  f ??= { t: path.length * DT, apex, tApex, path };
  flights.set(key, f);
  return f;
}

const swings = new Map();

/**
 * A run at hooks, simulated with physics.js: the hero runs at v px/s along a
 * ledge (top LEDGE_Y) that ends at x 0, presses jump at feet-x `at` and
 * holds on from then on, so he catches each hook he comes near and swings
 * until it lets him go. Hooks: [[x, y], ...]. Returns { grabs, land, path,
 * rel, free }: the hooks he caught (in order), where his feet come back down
 * to LEDGE_Y after the last swing (null if he never caught one), his feet
 * [x, y] after every physics step, the step at which the first hook let go
 * of him, and the first step after that at which he could grab again. Cached.
 */
function swingRun(v, hooks, at) {
  const key = `${v}|${hooks.join(";")}|${at}`;
  let s = swings.get(key);
  if (s) return s;
  const ledge = { type: "dock", x: -1e5, y: LEDGE_Y, w: 1e5, h: 200, solid: "full", safe: true, dx: 0, dy: 0 };
  const ks = hooks.map(([x, y]) => ({ x, y, grabbed: 0 }));
  const h = createHero(Math.min(at, 0) - 40, LEDGE_Y);
  h.ground = ledge;
  const path = [];
  const grabs = [];
  let land = null;
  let rel = null; // the step at which the first hook lets go of him
  let free = null; // ...and the first step after that at which he may grab again
  let pressed = false;
  let flew = false;
  for (let n = 0; n < 1200; n++) {
    if (!pressed && h.x >= at) {
      pressed = true;
      h.buffer = CONFIG.jumpBuffer;
    }
    const prevY = h.y;
    stepHero(h, DT, pressed, [ledge], v, {}, ks);
    if (pressed) path.push([h.x, h.y]);
    if (!h.ground) flew = pressed;
    else if (flew) break; // came back down on the ledge: no hook caught
    if (h.swing && grabs[grabs.length - 1] !== h.swing.hook) grabs.push(h.swing.hook);
    if (grabs.length && !h.swing && rel === null) rel = path.length - 1;
    if (rel !== null && free === null && h.grabCD <= 0) free = path.length - 1;
    if (grabs.length && !h.swing && h.vy > 0 && prevY < LEDGE_Y && h.y >= LEDGE_Y) {
      land = h.x;
      break;
    }
    if (h.y > LEDGE_Y + 200) break;
  }
  s = { grabs: grabs.map((k) => ks.indexOf(k)), land, path, rel, free };
  swings.set(key, s);
  return s;
}

// ---------------------------------------------------------------- builder

export class Builder {
  constructor(rng, theme, bpm = 120) {
    this.r = rng;
    this.x = 0;
    this.objects = [];
    this.decoKinds = theme?.decoKinds ?? ["lamp", "lifering", "coil"];
    this.perch = theme?.perch ?? "gull";
    this.bpm = bpm; // the zone song's tempo
    this.v = 400; // this chunk's run speed, px/s (set for each chunk)
  }

  // ---- time-based measures, at this chunk's speed

  // px covered in t seconds.
  sec(t) {
    return Math.round(this.v * t);
  }

  // px covered by a tap hop on flat ground.
  get hop() {
    return Math.round(this.v * flight("tap").t);
  }

  // px covered by a fully held jump on flat ground.
  get leap() {
    return Math.round(this.v * flight("full").t);
  }

  // px per beat of the zone's song.
  get beat() {
    return (this.v * 60) / this.bpm;
  }

  // px for a rhythmic spacing: a whole number of beats in [minSec, maxSec]
  // (the one nearest the middle), else a whole number of half beats, else
  // minSec.
  cadence(minSec, maxSec) {
    const beat = 60 / this.bpm;
    const mid = (minSec + maxSec) / 2;
    let best = null;
    for (const unit of [beat, beat / 2]) {
      for (let k = Math.ceil(minSec / unit - 1e-9); k * unit <= maxSec + 1e-9; k++) {
        const t = k * unit;
        if (best === null || Math.abs(t - mid) < Math.abs(best - mid)) best = t;
      }
      if (best !== null) break;
    }
    return this.sec(best ?? minSec);
  }

  // A jump at this speed: flight() plus `dist`, the px it covers.
  flight(kind = "full", o = {}) {
    const f = flight(kind, o);
    return { ...f, dist: Math.round(this.v * f.t) };
  }

  // A plain gap between two ledges at difficulty d (rule 3): 0.4-0.63 of a
  // full jump below difficulty 0.7, up to 0.75 above it.
  jumpGap(d) {
    const f = d < 0.7 ? lerp(0.4, 0.63, d / 0.7) : lerp(0.63, 0.75, (d - 0.7) / 0.3);
    return Math.round(this.leap * f);
  }

  // Where to take off (feet x) to come down on top of something H px higher
  // than the take-off ground whose left side is at X: the middle of the
  // range between just clearing its corner and landing right on its edge.
  // Null if a jump of `kind` cannot get that high.
  takeoffOnto(X, H, kind = "tap") {
    const f = flight(kind, { drop: -H });
    const hw = CONFIG.heroHalfWidth;
    const up = f.path.findIndex((y) => y >= H + 6);
    if (up < 0) return null;
    const late = X - hw - this.v * (up + 1) * DT;
    const early = X - hw - this.v * f.t;
    return Math.round((early + late) / 2);
  }

  /**
   * Notes along the real path of a jump of `kind` ("tap", "full" or seconds
   * held) taken at x0 at this speed, so they show the arc to fly.
   * o: { y: take-off surface, drop: how much lower the landing is, vy: a
   * bounce instead of a press, count, from/to: the part of the flight to
   * cover (fractions), lift: px above the feet (default: mid-body) }.
   * Returns the x where that jump lands.
   */
  notesJump(x0, kind = "full", o = {}) {
    const { y = LEDGE_Y, drop = 0, vy = 0, count = 4, from = 0.15, to = 0.85, lift = CONFIG.heroHeight / 2 } = o;
    const f = flight(kind, { vy, drop });
    const n = f.path.length;
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? (from + to) / 2 : from + ((to - from) * i) / (count - 1);
      const k = Math.min(n - 1, Math.max(0, Math.round(u * n) - 1));
      this.add({ type: "note", x: Math.round(x0 + this.v * (k + 1) * DT), y: Math.round(y - f.path[k] - lift) });
    }
    return Math.round(x0 + this.v * f.t);
  }

  // Notes over a plain gap of width g that starts here (call before gap()):
  // on a tap's arc if a tap clears it easily, else on a full jump's, centred
  // on the gap. o: { drop, y, count }.
  arcOver(g, o = {}) {
    const { drop = 0, y = LEDGE_Y, count = 4 } = o;
    const kind = g + Math.max(0, -drop) * 0.5 <= this.hop - 50 ? "tap" : "full";
    const span = this.flight(kind, { drop }).dist;
    return this.notesJump(Math.round(this.x + g / 2 - span / 2), kind, { y, drop, count });
  }

  /**
   * Hooks [[dx, y], ...] hung past the end of a ledge (dx from its end),
   * tried at this speed for take-offs every 8 px (see swingRun): returns
   * { lo, hi } the take-off feet-x range, relative to the ledge's end, that
   * catches every hook when the jump is held on, `land` the earliest
   * distance from the ledge's end at which such a swing comes back down to
   * the ledge's height, and for the take-off in the middle of the range
   * `path` (feet positions), `rel` (the step at which the first hook lets
   * go) and `free` (the first step after that at which he may grab again).
   * Null if no take-off catches them all.
   */
  swing(hooks) {
    let lo = null;
    let hi = null;
    let land = Infinity;
    for (let at = -this.sec(1.0); at <= this.sec(0.15); at += 8) {
      const s = swingRun(this.v, hooks, at);
      if (s.grabs.length !== hooks.length || s.land === null) continue;
      lo ??= at;
      hi = at;
      land = Math.min(land, s.land);
    }
    if (lo === null) return null;
    const mid = lo + Math.round((hi - lo) / 16) * 8;
    return { ...swingRun(this.v, hooks, mid), lo, hi, land: Math.round(land) };
  }

  // Notes along a simulated path of feet positions (shifted by x0), at
  // even steps between the fractions from and to of it, at mid-body height.
  notesPath(path, x0, { from = 0.1, to = 0.9, count = 5, lift = CONFIG.heroHeight / 2 } = {}) {
    const n = path.length;
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? (from + to) / 2 : from + ((to - from) * i) / (count - 1);
      const [px, py] = path[Math.min(n - 1, Math.max(0, Math.round(u * (n - 1))))];
      this.add({ type: "note", x: Math.round(x0 + px), y: Math.round(py - lift) });
    }
  }

  // ---- placing things

  add(o) {
    this.objects.push(o);
    return o;
  }

  gap(w) {
    this.x += w;
  }

  // A safe ledge (dock, rock shelf, floor...) with some dressing on it.
  ledge(w, { dress = true, y = LEDGE_Y } = {}) {
    const x0 = this.x;
    this.add({ type: "dock", x: x0, y, w });
    if (dress && w >= 380) {
      const kinds = this.decoKinds;
      const k = kinds[Math.floor(this.r() * kinds.length)];
      this.add({ type: "deco", kind: k, x: x0 + 90 + Math.floor(this.r() * Math.max(1, w - 300)), y });
    }
    if (dress && this.r() < 0.45) this.add({ type: "deco", kind: this.perch, x: x0 + w - 16, y: y - 26 });
    this.x += w;
    return { x0, x1: this.x };
  }

  notesRow(x, y, w, count) {
    this.add({ type: "notes", x, y, w, h: 0, count });
  }

  notesArc(x, y, w, h, count) {
    this.add({ type: "notes", x, y, w, h, count });
  }

  crate(x, h = 80, base = LEDGE_Y, w = 80) {
    this.add({ type: "crate", x, y: base, w, h });
  }
}

const CW = 80; // a standard crate

// Each chunk: (builder, difficulty 0..1, options) => void. The builder's x
// is the end of the previous ledge on entry and must be the end of a ledge
// on exit; b.v is the chunk's run speed.
export const CHUNKS = {
  start(b) {
    b.add({ type: "deco", kind: "stack", x: 30, y: LEDGE_Y });
    b.ledge(b.sec(2.4), { dress: false });
    b.add({ type: "deco", kind: b.decoKinds[0], x: 300, y: LEDGE_Y });
    b.notesRow(b.sec(1.1), LEDGE_Y - 50, b.sec(0.7), 4);
  },

  // Two easy gaps between short ledges, with the arc to fly in notes.
  warmup(b, d) {
    for (let i = 0; i < 2; i++) {
      const g = b.jumpGap(d * 0.5);
      b.arcOver(g);
      b.gap(g);
      b.ledge(b.sec(lerp(1.25, 1.0, d)));
    }
  },

  // Crate steps: hop up one crate, up to two, and down the far side. Each
  // step is a beat long, so the hops keep time.
  crateSteps(b, d) {
    const g = b.jumpGap(d * 0.6);
    b.arcOver(g);
    b.gap(g);
    const cw = Math.max(CW, Math.round(b.cadence(0.45, 0.6) / 2)); // two crates make a step
    const lead = b.sec(1.0);
    const down = d > 0.4 ? cw : 0;
    const { x0 } = b.ledge(lead + 3 * cw + down + b.sec(0.75), { dress: false });
    const X = x0 + lead;
    b.crate(X, 70, LEDGE_Y, cw);
    b.crate(X + cw, 70, LEDGE_Y, cw);
    b.crate(X + 2 * cw, 70, LEDGE_Y, cw);
    b.crate(X + 2 * cw, 70, LEDGE_Y - 70, cw);
    if (down) b.crate(X + 3 * cw, 70, LEDGE_Y, cw);
    b.notesJump(b.takeoffOnto(X, 70), "tap", { drop: -70, count: 3 });
    b.notesJump(b.takeoffOnto(X + 2 * cw, 70), "tap", { y: LEDGE_Y - 70, drop: -70, count: 3 });
  },

  // Bobbing barrels over the water, one jump each: tap hops a beat apart,
  // or (o.leap) full jumps a beat and a half apart, to teach the hold.
  // They bob in a swell that travels with the hero: each barrel is one
  // jump's time behind the one before, so every barrel he lands on is at
  // the height the one he left was at, whenever he comes.
  barrelRun(b, d, o = {}) {
    const n = o.count ?? 3 + Math.round(d * 2);
    const kind = o.leap ? "full" : "tap";
    const w = Math.round(lerp(84, 76, d));
    const by = 540; // barrel tops bob around this
    const bob = Math.round(lerp(10, 18, d));
    const freq = CONFIG.barrelBobFreq;
    const phase0 = b.r() * Math.PI * 2;
    const pitch = o.leap ? b.cadence(0.7, 0.8) : b.cadence(0.45, 0.6);
    const on = b.flight(kind, { drop: by - LEDGE_Y }).dist;
    const off = b.flight(kind, { drop: LEDGE_Y - by }).dist;
    // Take off just before the ledge's end to land mid-barrel.
    let x = b.x + on - w / 2 - b.sec(0.05);
    b.notesJump(x + w / 2 - on, kind, { drop: by - LEDGE_Y, count: 3 });
    for (let i = 0; i < n; i++) {
      const phase = (((phase0 - (freq * i * pitch) / b.v) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      b.add({ type: "barrel", x: Math.round(x), y: by, w, bob, freq, phase });
      b.notesJump(x + w / 2, kind, { y: by, drop: i < n - 1 ? 0 : LEDGE_Y - by, count: 3 });
      if (i < n - 1) x += pitch;
    }
    // The ledge starts where a jump from the last barrel's middle comes down
    // a little early.
    b.x = Math.round(x + w / 2 + off - b.sec(0.2));
    b.ledge(b.sec(1.1));
  },

  // A critter on the dock (two side by side when harder): jump high over
  // or whistle.
  critterDock(b, d) {
    const g = b.jumpGap(d * 0.7);
    b.arcOver(g);
    b.gap(g);
    const two = d > 0.5;
    const lead = b.sec(1.0);
    const sp = two ? b.sec(0.24) : 0;
    const { x0 } = b.ledge(lead + sp + b.sec(0.9));
    const cx = x0 + lead;
    b.add({ type: "critter", x: cx, y: LEDGE_Y });
    if (two) b.add({ type: "critter", x: cx + sp, y: LEDGE_Y });
    b.notesJump(Math.round(cx + sp / 2 - b.leap / 2), "full", { count: 3, from: 0.3, to: 0.7 });
  },

  // A critter on a crate, then one on the ground.
  critterCrate(b, d) {
    const g = b.jumpGap(d * 0.7);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(1.0);
    const sp = b.sec(0.9);
    const { x0 } = b.ledge(lead + CW + sp + b.sec(0.9));
    const X = x0 + lead;
    b.crate(X, 80);
    b.add({ type: "critter", x: X + CW / 2, y: LEDGE_Y - 80 });
    b.add({ type: "critter", x: X + CW + sp, y: LEDGE_Y });
    b.notesJump(Math.round(X + CW / 2 - b.leap / 2), "full", { count: 4, from: 0.25, to: 0.75 });
  },

  // Two drifting rafts between ledges.
  raftHop(b, d) {
    const drift = Math.round(lerp(16, 26, d));
    const rw = 170;
    const ry = 570;
    const g = b.jumpGap(lerp(0.1, 0.45, d));
    let x = b.x;
    for (let i = 0; i < 2; i++) {
      const drop = i === 0 ? ry - LEDGE_Y : 0;
      b.x = x;
      b.arcOver(g, { y: i === 0 ? LEDGE_Y : ry, drop, count: 3 });
      x += g;
      b.add({ type: "raft", x, y: ry, w: rw, drift, phase: i * 2.1 + b.r() });
      x += rw;
    }
    b.x = x;
    b.arcOver(g, { y: ry, drop: LEDGE_Y - ry, count: 3 });
    b.gap(g);
    b.ledge(b.sec(1.1));
  },

  // A pyramid of crates: one high jump onto the top, or hop and hop.
  crateStack(b, d) {
    const g = b.jumpGap(d * 0.6);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(1.05);
    const { x0 } = b.ledge(lead + 3 * CW + b.sec(0.8), { dress: false });
    const X = x0 + lead;
    b.crate(X, 80);
    b.crate(X + CW, 80);
    b.crate(X + CW, 80, LEDGE_Y - 80);
    b.crate(X + 2 * CW, 80);
    b.notesJump(b.takeoffOnto(X + CW, 160, "full"), "full", { drop: -160, count: 3, from: 0.3, to: 0.8 });
  },

  // ---- Instrument set pieces.

  tubaPickup(b) {
    const g = b.jumpGap(0.25);
    b.arcOver(g);
    b.gap(g);
    const { x0 } = b.ledge(b.sec(1.4));
    b.add({ type: "power", kind: "tuba", x: x0 + b.sec(0.65), y: 470 });
  },

  // The washboard: dash through a row of critters (WHAM!). The dash ends
  // on this chunk's run-out, so the next chunk is played at its own speed.
  dashRun(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(0.45);
    const dash = b.v * CONFIG.dashMultiplier; // px/s while it lasts
    const first = lead + Math.round(dash * 0.75);
    const sp = Math.round(dash * 0.32);
    const left = Math.max(0, CONFIG.powerTime.washboard - 0.75 - 3 * 0.32); // seconds of dash past the last critter
    const { x0 } = b.ledge(first + 3 * sp + Math.round(dash * left) + b.sec(0.3));
    b.add({ type: "power", kind: "washboard", x: x0 + lead, y: 470 });
    for (let k = 0; k < 4; k++) b.add({ type: "critter", x: x0 + first + k * sp, y: LEDGE_Y });
    b.notesRow(x0 + first - Math.round(sp / 2), LEDGE_Y - 50, 4 * sp, 7);
  },

  // ---- Boss chase: a lever that sends cargo crashing into the Captain.
  bossSwitch(b, d) {
    const g = b.jumpGap(d * 0.6);
    b.arcOver(g);
    b.gap(g);
    const at = b.sec(1.0);
    const { x0 } = b.ledge(at + b.sec(0.7), { dress: false });
    b.add({ type: "switch", x: x0 + at, y: LEDGE_Y });
    b.notesRow(x0 + at - b.sec(0.5), LEDGE_Y - 50, b.sec(0.4), 3);
  },

  // ---- Film-reel hiding places (one per level).

  // A springboard over a tall wall; the reel floats where only a held
  // bounce reaches.
  reelSpring(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(1.0);
    const vy = CONFIG.springVelocity;
    const low = flight("tap", { vy });
    const high = flight("full", { vy });
    const hw = CONFIG.heroHalfWidth;
    // The wall stands where a plain bounce has just cleared its corner.
    const up = low.path.findIndex((y) => y >= 3 * CW + 6);
    const wallDx = 8 + hw + b.sec((up + 1) * DT) + b.sec(0.1);
    const { x0 } = b.ledge(lead + wallDx + CW + b.sec(1.0), { dress: false });
    const sx = x0 + lead;
    b.add({ type: "spring", x: sx, y: LEDGE_Y });
    for (let k = 0; k < 3; k++) b.crate(sx + wallDx, 80, LEDGE_Y - k * CW);
    b.notesJump(sx + 8, "tap", { vy, count: 4, from: 0.1, to: 0.6 });
    b.add({ type: "reel", x: sx + 8 + b.sec(high.tApex), y: Math.round(LEDGE_Y - (low.apex + high.apex) / 2 - 20) });
  },

  // A critter to flip with a whistle and bounce off; the reel floats at the
  // top of that bounce.
  reelBounce(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(1.1);
    const { x0 } = b.ledge(lead + b.sec(1.2));
    const cx = x0 + lead;
    b.add({ type: "critter", x: cx, y: LEDGE_Y });
    const f = flight("tap", { vy: CONFIG.critterBounceVelocity });
    const feet = LEDGE_Y - 2 * CONFIG.critterRadius + 2; // standing on a flipped critter
    b.add({ type: "reel", x: cx + b.sec(f.tApex), y: Math.round(feet - f.apex - 24) });
  },

  // A tutorial card, shown o.lead seconds of running before the next chunk
  // (or at o.x). Takes no room.
  hint(b, d, o) {
    const x = o.x ?? b.x - b.sec(o.lead ?? 1.0);
    b.add({ type: "hint", x, text: o.text, desktop: o.desktop ?? o.text });
  },

  landing(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g, { count: 5 });
    b.gap(g);
    const x0 = b.x;
    const flag = b.sec(1.3);
    const stop = Math.round((b.v * b.v) / (2 * CONFIG.winBrake)); // where he comes to a stop past the flag
    const w = flag + stop + 1150;
    b.add({ type: "dock", x: x0, y: LEDGE_Y, w, landing: true });
    b.x += w;
    b.landing = x0 + flag;
    b.notesRow(x0 + b.sec(0.2), LEDGE_Y - 50, b.sec(0.35), 3);
    b.add({ type: "deco", kind: "stack", x: x0 + 120, y: LEDGE_Y });
    // The shed (or gate) stands just clear of where he stops.
    const shed = b.landing + stop + 42;
    b.add({ type: "deco", kind: "shed", x: shed, y: LEDGE_Y });
    b.add({ type: "deco", kind: "stack", x: shed + 380, y: LEDGE_Y, flip: true });
    b.add({ type: "deco", kind: b.perch, x: shed + 460, y: LEDGE_Y });
  },

  // ---- Hooks: hold to grab, let go to fling. Every swing carries the same
  // energy (CONFIG.hookSwingSpeed), so held to the end it always flings him
  // the same way; the gaps are laid out by simulating that.

  // A gap too wide to jump, with a hook over it: jump and keep holding.
  hookSwing(b, d) {
    const g = b.jumpGap(d * 0.5);
    b.arcOver(g);
    b.gap(g);
    const { x1 } = b.ledge(b.sec(1.0));
    const hx = b.sec(0.45);
    const s = b.swing([[hx, HOOK_Y]]);
    b.add({ type: "hook", x: x1 + hx, y: HOOK_Y });
    b.notesPath(s.path, x1, { from: 0.42, to: 0.92, count: 5 });
    const margin = Math.round(lerp(b.sec(0.32), b.sec(0.14), d));
    b.gap(s.land - margin);
    b.ledge(margin + b.sec(0.8));
  },

  // Two hooks in a row: the second hangs where he can catch it as soon as
  // the first has flung him, if he holds on (or lets go and grabs again).
  hookChain(b, d) {
    const g = b.jumpGap(d * 0.5);
    b.arcOver(g);
    b.gap(g);
    const { x1 } = b.ledge(b.sec(1.0));
    const h1 = [b.sec(0.45), HOOK_Y];
    const one = b.swing([h1]);
    const [fx] = one.path[one.free];
    const h2 = [Math.round(fx + lerp(150, 175, d)), HOOK_Y];
    const s = b.swing([h1, h2]);
    b.add({ type: "hook", x: x1 + h1[0], y: HOOK_Y });
    b.add({ type: "hook", x: x1 + h2[0], y: HOOK_Y });
    b.notesPath(s.path.slice(s.rel), x1, { from: 0.05, to: 0.9, count: 6 });
    const margin = Math.round(lerp(b.sec(0.32), b.sec(0.14), d));
    b.gap(s.land - margin);
    b.ledge(margin + b.sec(0.8));
  },

  // Ledges that give way a moment after you land: hop along them, one a beat.
  crumbleRun(b, d) {
    const n = 3 + Math.round(d * 2);
    const pitch = b.cadence(0.45, 0.6);
    const g = Math.round(b.hop * lerp(0.3, 0.45, d));
    const w = Math.max(110, pitch - g);
    const g0 = b.jumpGap(d * 0.5);
    b.arcOver(g0);
    b.gap(g0);
    for (let i = 0; i < n; i++) {
      b.add({ type: "crumble", x: b.x, y: LEDGE_Y, w });
      b.x += w;
      const gg = i < n - 1 ? g : b.jumpGap(d * 0.5);
      b.arcOver(gg, { count: i < n - 1 ? 2 : 3 });
      b.gap(gg);
    }
    b.ledge(b.sec(1.0));
  },

  // A springboard launches you over a tall wall of crates (no input needed;
  // the notes show the arc).
  springWall(b, d) {
    const g = b.jumpGap(d * 0.5);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(lerp(0.9, 0.7, d));
    const vy = CONFIG.springVelocity;
    const low = flight("tap", { vy });
    // The wall stands where a plain bounce has just cleared its corner.
    const up = low.path.findIndex((y) => y >= 3 * CW + 6);
    const wallDx = 8 + CONFIG.heroHalfWidth + b.sec((up + 1) * DT) + b.sec(0.06);
    const landDx = 8 + b.sec(low.t);
    const { x0 } = b.ledge(lead + Math.max(wallDx + CW, landDx) + b.sec(0.6), { dress: false });
    const sx = x0 + lead;
    b.add({ type: "spring", x: sx, y: LEDGE_Y });
    for (let k = 0; k < 3; k++) b.crate(sx + wallDx, 80, LEDGE_Y - k * CW);
    b.notesJump(sx + 8, "tap", { vy, count: 5, from: 0.12, to: 0.88 });
  },

  // Paint-stroke steps that blink out together for the last quarter beat of
  // every bar (so it works at any tempo and speed): hop the gaps between
  // them, and be in the air when they tremble. A step and its gap last
  // three beats, which leaves room for both hops wherever the bar falls.
  beatSteps(b, d) {
    const n = 2 + Math.round(d);
    const pitch = b.sec((3 * 60) / b.bpm);
    const g = b.jumpGap(lerp(0.05, 0.4, d));
    const g0 = b.jumpGap(d * 0.5);
    b.arcOver(g0);
    b.gap(g0);
    for (let i = 0; i < n; i++) {
      b.add({ type: "beat", x: b.x, y: LEDGE_Y, w: pitch - g, period: 4, on: 3.75, offset: 0 });
      b.x += pitch - g;
      const gg = i < n - 1 ? g : b.jumpGap(d * 0.5);
      b.arcOver(gg, { count: 3 });
      b.gap(gg);
    }
    b.ledge(b.sec(1.0));
  },

  // Platforms riding up and down on chains, a hop apart. They move in a
  // swell that travels with the hero (each one hop's time behind the one
  // before), so every lift he lands on is where the last one was.
  liftHop(b, d) {
    const n = 2 + Math.round(d);
    const w = Math.max(160, b.sec(0.38));
    const range = Math.round(lerp(36, 64, d));
    const speed = lerp(1.6, 2.2, d);
    const baseY = 480;
    const pitch = Math.max(w + 60, b.cadence(0.6, 0.8));
    const g0 = b.jumpGap(lerp(0.2, 0.5, d));
    b.arcOver(g0, { drop: baseY - LEDGE_Y, count: 3 });
    b.gap(g0);
    const phase0 = b.r() * TAU;
    for (let i = 0; i < n; i++) {
      const phase = (((phase0 - (speed * i * pitch) / b.v) % TAU) + TAU) % TAU;
      b.add({ type: "lift", x: b.x, y: baseY, w, range, speed, phase });
      if (i === n - 1) break;
      b.x += w;
      b.arcOver(pitch - w, { y: baseY, count: 3 });
      b.x += pitch - w;
    }
    b.x += w;
    const g1 = b.jumpGap(lerp(0.2, 0.5, d));
    b.arcOver(g1, { y: baseY, drop: LEDGE_Y - baseY, count: 3 });
    b.gap(g1);
    b.ledge(b.sec(1.0));
  },

  // Bounce from balloon to balloon across open water. They hang one plain
  // bounce apart, so after the jump onto the first the bounces carry him;
  // in harder rows one gap is a held bounce long (the notes show which).
  balloonHop(b, d) {
    const n = 2 + Math.round(d * 2);
    const vy = CONFIG.balloonVelocity;
    const top = 440; // balloon tops bob around this
    const rise = LEDGE_Y - top;
    const g = b.jumpGap(d * 0.4);
    b.arcOver(g);
    b.gap(g);
    const { x1 } = b.ledge(b.sec(0.9));
    // The first balloon is where a full jump from just before the ledge's
    // end comes down on it.
    const t0 = x1 - b.sec(0.12);
    let mid = b.notesJump(t0, "full", { drop: -rise, count: 3 });
    for (let i = 0; i < n; i++) {
      b.add({ type: "balloon", x: Math.round(mid - 28), y: top });
      if (i === n - 1) break;
      const kind = d >= 0.6 && i === n - 2 ? "full" : "tap";
      mid = b.notesJump(mid, kind, { vy, y: top, count: 3 });
    }
    // Down from the last one to a ledge.
    const end = b.notesJump(mid, "tap", { vy, y: top, drop: rise, count: 3 });
    b.x = Math.round(end - b.sec(0.3));
    b.ledge(b.sec(1.1));
  },

  // A hall with floating ghosts at head height: whistle to spook them (and
  // collect the notes under them), or jump high over them.
  ghostHall(b, d) {
    const g = b.jumpGap(d * 0.6);
    b.arcOver(g);
    b.gap(g);
    const two = d > 0.5;
    const lead = b.sec(1.0);
    const sp = two ? b.sec(lerp(0.6, 0.8, d)) : 0;
    const { x0 } = b.ledge(lead + sp + b.sec(0.9));
    b.add({ type: "ghost", x: x0 + lead, y: 450 });
    if (two) b.add({ type: "ghost", x: x0 + lead + sp, y: 450, range: 60 });
    b.notesRow(x0 + lead - b.sec(0.3), 470, sp + b.sec(0.6), two ? 6 : 4);
  },

  // The bass drum: BOOM the wall of crates (and the critter past it) away.
  drumWall(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(0.5);
    const wall = lead + b.sec(1.1);
    const crit = wall + 90 + b.sec(0.8);
    const { x0 } = b.ledge(crit + b.sec(0.9), { dress: false });
    b.add({ type: "power", kind: "drum", x: x0 + lead, y: 470 });
    b.add({ type: "crate", x: x0 + wall, y: LEDGE_Y, w: 90, h: 90, breakable: true });
    b.add({ type: "crate", x: x0 + wall, y: LEDGE_Y - 90, w: 90, h: 70, breakable: true });
    b.add({ type: "critter", x: x0 + crit, y: LEDGE_Y });
    b.notesRow(x0 + wall - b.sec(0.1), 470, 90 + b.sec(0.2), 3);
  },

  // The slide trombone: a gap far too wide to jump, glided across.
  tromboneGap(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g);
    b.gap(g);
    const lead = b.sec(0.5);
    const { x0, x1 } = b.ledge(lead + b.sec(1.1));
    b.add({ type: "power", kind: "trombone", x: x0 + lead, y: 470 });
    b.add({ type: "hint", x: x0 + lead + b.sec(0.05), text: "JUMP, THEN HOLD TO GLIDE", desktop: "JUMP, THEN HOLD SPACE TO GLIDE" });
    // A jump held all the way glides this far; the gap takes about two thirds of it.
    const glide = b.flight("full", { glide: true });
    const gap = Math.max(Math.round(b.leap * 1.45), Math.round(glide.dist * 0.65));
    const at = x1 - Math.round((glide.dist - gap) / 2); // the middle of the take-offs that make it
    const f = flight("full", { glide: true });
    b.notesPath(f.path.map((y, k) => [b.v * (k + 1) * DT, LEDGE_Y - y]), at, { from: 0.2, to: 0.85, count: 6 });
    b.gap(gap);
    // Long enough that a glide held all the way from the last moment lands on it.
    b.ledge(Math.max(b.sec(1.1), glide.dist - gap + b.sec(0.55)));
  },

  // A hook over a gap; the reel floats at the top of the fling.
  reelHook(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g);
    b.gap(g);
    const { x1 } = b.ledge(b.sec(1.0));
    const hx = b.sec(0.45);
    const s = b.swing([[hx, HOOK_Y]]);
    b.add({ type: "hook", x: x1 + hx, y: HOOK_Y });
    b.notesPath(s.path.slice(0, s.rel), x1, { from: 0.45, to: 0.95, count: 3 });
    const top = s.path.slice(s.rel).reduce((a, p) => (p[1] < a[1] ? p : a));
    b.add({ type: "reel", x: Math.round(x1 + top[0]), y: Math.round(top[1] - CONFIG.heroHeight / 2) });
    const margin = b.sec(0.25);
    b.gap(s.land - margin);
    b.ledge(margin + b.sec(0.8));
  },
};

// Chunks that take no room on the course (they do not get a speed of their own).
const NO_ROOM = new Set(["hint"]);

/**
 * Expand a chunk list into plain level objects.
 * opts.bpm is the zone song's tempo; opts.speed = [start, end] the level's
 * run speed. Chunk i of n gets the speed start + (end - start) x
 * smoothstep(i / (n - 1)) (the landing counts as the last chunk).
 * Returns { objects, landingX, breaks }, breaks = [{ x, v }]: from x on the
 * course runs at v (level.speedAt blends between them).
 */
export function buildFromChunks(list, rng, theme, opts = {}) {
  const b = new Builder(rng, theme, opts.bpm ?? 120);
  const [v0, v1] = opts.speed ?? CONFIG.zoneSpeed.river;
  const hasLanding = list.some(([name]) => name === "landing");
  const n = list.filter(([name]) => !NO_ROOM.has(name)).length + (hasLanding ? 0 : 1);
  const breaks = [];
  let i = 0;
  const enter = () => {
    b.v = n > 1 ? v0 + (v1 - v0) * smoothstep(i / (n - 1)) : v0;
    breaks.push({ x: b.x, v: b.v });
    i++;
  };
  for (const [name, d = 0.5, o = {}] of list) {
    const fn = CHUNKS[name];
    if (!fn) throw new Error(`Unknown chunk "${name}"`);
    if (!NO_ROOM.has(name)) enter();
    fn(b, d, o);
  }
  if (!b.landing) {
    enter();
    CHUNKS.landing(b);
  }
  return { objects: b.objects, landingX: b.landing, breaks };
}
