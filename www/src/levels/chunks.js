// Level building blocks. A level can list its objects directly or as a
// sequence of chunks: ["chunkName", difficulty 0..1, options]. Chunks are
// placed left to right; every chunk starts just after a safe ledge and ends
// on one, so any sequence is playable. The daily matinee picks chunks too.
//
// Chunks are authored in time, not pixels. Every chunk runs at one speed
// (b.v, px/s): the level's speed profile ramps across the chunk list, and
// horizontal distances come from that speed and from jumps simulated with
// the game's own physics (b.sec, b.hop, b.leap, b.beat, b.pulse...), so a
// chunk plays the same at any speed. Vertical sizes stay in pixels. The
// zone's song sets the beat: b.beats(n) and b.pulse(min) keep rhythmic
// spacings on whole or half beats, b.notesJump puts the notes of a move
// half a beat apart on its real path, and every beat floor of a chunk
// shares one beat clock (b.beatClock), so a chunk plays the same at any
// music phase too.
//
// Fairness rules every chunk keeps at its own speed (tools/level-check.html
// measures them):
//  1. every required input has a timing window of at least 130 ms (180 ms in
//     zone 1 and in any chunk at difficulty < 0.3);
//  2. after a required landing there is at least 0.45 s of clear running
//     before the next required input, except inside a rhythmic row, where
//     the cadence is one input per pulse, at least 0.45 s (b.row marks
//     those; REST and EXIT below are this rule in numbers);
//  3. a plain gap between ledges is 0.4-0.75 x b.leap wide (b.jumpGap); only
//     difficulty >= 0.7 uses the top third;
//  4. a chunk starts just after a safe ledge and ends on one;
//  5. no stretch of more than ~1.6 s with nothing to do or collect, except
//     the level's first 2.5 s and the run-out after the landing flag.
import { CONFIG } from "../config.js";
import { createHero, stepHero, startJump, startDive, respawnRoom } from "../physics.js";

export const LEDGE_Y = 520;
const HOOK_Y = 200; // hooks hang this high: above his hand at the top of a full jump
const TAU = Math.PI * 2;
const SPRING_W = 64; // a springboard's width (entities/mechanics.js)

// Rule 2 in numbers. A required jump is laid out to take off REST seconds
// after the landing before it (0.45 s, and a margin: a player comes down a
// little later than the arc the notes show, or takes off a little early),
// and a chunk's last ledge runs on for EXIT seconds after its last landing:
// the rest, and the lead the next chunk's first take-off needs (every chunk
// opens with a jump from that ledge).
const REST = 0.6;
const EXIT = 0.8;
// Any descent onto a critter is a stomp, so the take-off window of a jump
// over critters reaches earlier than the clear jump's, and a held stomp
// comes down later than the jump over. The critter chunks stand their
// critters STOMP_LEAD further on, to keep that window's middle REST after
// the landing before it, and run on EXIT past where a held stomp off the
// last critter comes down (b.stompLand).
const STOMP_LEAD = 0.15;
// A rhythmic spacing is never shorter than this (rule 2's 0.45 s); b.pulse
// rounds it up to a whole or half beat.
const PULSE_MIN = 0.45;
// Tutorial cards (E17): a card shows where he last comes down before the
// chunk it introduces, and that chunk's first input comes at least
// CARD_LEAD after it; the chunk's run-in is stretched by up to RUNIN_MAX
// for that.
const CARD_LEAD = 1.2;
const RUNIN_MAX = 0.5;
// The gap between two beat-floor strokes (beatSteps), in seconds.
const STROKE_GAP = 0.18;
const HOP_GAP = 0.3; // beatSteps' gaps on and off the strokes: wider ones leave a blink at some phases
// The trombone's own card shows this long before the take-off it teaches.
const HINT_LEAD = 2.0;
// The pit check: the far side of every pit is at most SAFE_REACH seconds of
// running past the end of a respawn point (a ledge long enough for the
// whole respawn run-in, respawnRoom in physics.js).
const SAFE_REACH = 2.5;
// The notes of a prize chord stand this far apart, one above the other.
const PRIZE_STEP = 34;
// Chunks that are only fair up to a run speed: they are played no faster.
const MAX_SPEED = { barrelRun: CONFIG.barrelMaxSpeed };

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

// Seconds he takes to drop `drop` px after running off an edge (simulated).
export function fallTime(drop) {
  const key = `fall|${drop}`;
  let t = flights.get(key);
  if (t !== undefined) return t;
  const h = createHero(0, 0);
  let n = 0;
  while (h.y < drop && n < 2000) {
    stepHero(h, DT, false, [], 0, {});
    n++;
  }
  t = n * DT;
  flights.set(key, t);
  return t;
}

const swings = new Map(); // emptied after every build (see buildFromChunks)

/**
 * A run at hooks, simulated with physics.js: the hero runs at v px/s along a
 * ledge (top LEDGE_Y) that ends at x 0, presses jump at feet-x `at` and
 * holds on from then on, so he catches each hook he comes near and swings
 * until it lets him go. Hooks: [[x, y], ...]. Returns { grabs, land, path,
 * rel, free }: the hooks he caught (in order), where his feet come back down
 * to LEDGE_Y after the last swing (null if he never caught one), his feet
 * [x, y] after every physics step from the press on (only if `keepPath`,
 * else null), the step at which the first hook let go of him, and the first
 * step after that at which he could grab again. Cached without the path.
 */
function swingRun(v, hooks, at, keepPath = false) {
  const key = `${v}|${hooks.join(";")}|${at}`;
  let s = keepPath ? null : swings.get(key);
  if (s) return s;
  const ledge = { type: "dock", x: -1e5, y: LEDGE_Y, w: 1e5, h: 200, solid: "full", safe: true, dx: 0, dy: 0 };
  const ks = hooks.map(([x, y]) => ({ x, y, grabbed: 0 }));
  const h = createHero(Math.min(at, 0) - 40, LEDGE_Y);
  h.ground = ledge;
  const path = keepPath ? [] : null;
  const grabs = [];
  let land = null;
  let rel = null; // the step at which the first hook lets go of him
  let free = null; // ...and the first step after that at which he may grab again
  let pressed = false;
  let flew = false;
  let k = -1; // steps since the press
  for (let n = 0; n < 1200; n++) {
    if (!pressed && h.x >= at) {
      pressed = true;
      h.buffer = CONFIG.jumpBuffer;
    }
    const prevY = h.y;
    stepHero(h, DT, pressed, [ledge], v, {}, ks);
    if (pressed) {
      k++;
      if (path) path.push([h.x, h.y]);
    }
    if (!h.ground) flew = pressed;
    else if (flew) break; // came back down on the ledge: no hook caught
    if (h.swing && grabs[grabs.length - 1] !== h.swing.hook) grabs.push(h.swing.hook);
    if (grabs.length && !h.swing && rel === null) rel = k;
    if (rel !== null && free === null && h.grabCD <= 0) free = k;
    if (grabs.length && !h.swing && h.vy > 0 && prevY < LEDGE_Y && h.y >= LEDGE_Y) {
      land = h.x;
      break;
    }
    if (h.y > LEDGE_Y + 200) break;
  }
  s = { grabs: grabs.map((g) => ks.indexOf(g)), land, path, rel, free };
  if (!keepPath) swings.set(key, s);
  return s;
}

// The flights b.notesJump knows by name: [how the input is held, the speed
// it is launched at (0: a jump pressed on the ground)].
const MOVES = {
  tap: ["tap", 0],
  hop: ["tap", 0],
  full: ["full", 0],
  leap: ["full", 0],
  S: ["tap", "stomp"],
  L: ["full", "stomp"],
  BOING: ["tap", "boing"],
  SLAM: ["tap", "slam"],
  spring: ["tap", "spring"],
  springHeld: ["full", "spring"],
  balloon: ["tap", "balloon"],
  balloonHeld: ["full", "balloon"],
};

function moveOf(kind) {
  if (typeof kind === "number") return [kind, 0];
  const m = MOVES[kind];
  if (!m) throw new Error(`notesJump: unknown move "${kind}"`);
  const c = CONFIG;
  const vy = { stomp: c.stompVelocity, boing: c.critterBounceVelocity, slam: c.stompVelocity * c.slamBoost, spring: c.springVelocity, balloon: c.balloonVelocity }[m[1]] ?? 0;
  return [m[0], vy];
}

// When a fling lets go: "bottom" as he passes under the hook, "sweet" 45
// degrees up the far side, "auto" never (the hook throws him).
const RELEASE = { bottom: 0, sweet: Math.PI / 4, auto: Infinity };

/**
 * A swing at one hook (hx, hy) past the end of a ledge (top LEDGE_Y, ending
 * at x 0), run at v px/s: the jump is pressed at feet-x `at` and held until
 * the swing reaches the release angle (RELEASE). Returns { path: feet [x, y]
 * after every step from the press on, rel: the step he let go at, land: x
 * where his feet come back down to LEDGE_Y, mid: x where they come down
 * through y = midY (null if he never gets above it), top: [x, y] of the
 * highest point after letting go }, or null if he never caught the hook.
 */
function flingRun(v, hx, hy, at, release, midY) {
  const ledge = { type: "dock", x: -1e5, y: LEDGE_Y, w: 1e5, h: 200, solid: "full", safe: true, dx: 0, dy: 0 };
  const ks = [{ x: hx, y: hy, grabbed: 0 }];
  const h = createHero(Math.min(at, 0) - 40, LEDGE_Y);
  h.ground = ledge;
  const stop = RELEASE[release] ?? Infinity;
  const path = [];
  let pressed = false;
  let caught = false;
  let rel = null;
  let mid = null;
  let land = null;
  let top = null;
  for (let n = 0; n < 1200; n++) {
    if (!pressed && h.x >= at) {
      pressed = true;
      h.buffer = CONFIG.jumpBuffer;
    }
    const held = pressed && rel === null && !(h.swing && h.swing.theta >= stop);
    const prevY = h.y;
    stepHero(h, DT, held, [ledge], v, {}, ks);
    if (pressed) path.push([h.x, h.y]);
    if (h.swing) caught = true;
    if (!caught && pressed && h.ground) break; // came back down without catching it
    if (caught && !h.swing && rel === null) rel = path.length - 1;
    if (rel !== null) {
      if (top === null || h.y < top[1]) top = [h.x, h.y];
      if (mid === null && h.vy > 0 && prevY < midY && h.y >= midY) mid = h.x;
      if (h.vy > 0 && prevY < LEDGE_Y && h.y >= LEDGE_Y) {
        land = h.x;
        break;
      }
    }
    if (h.y > LEDGE_Y + 200) break;
  }
  if (rel === null) return null;
  const r = (q) => Math.round(q);
  return { path, rel, land: land === null ? null : r(land), mid: mid === null ? null : r(mid), top: top && [r(top[0]), r(top[1])] };
}

// ---------------------------------------------------------------- builder

export class Builder {
  constructor(rng, theme, bpm = 120, meter = 4) {
    this.r = rng;
    this.x = 0;
    this.objects = [];
    this.decoKinds = theme?.decoKinds ?? ["lamp", "lifering", "coil"];
    this.perch = theme?.perch ?? "gull";
    this.bpm = bpm; // the zone song's tempo
    this.meter = meter; // ...and beats in a bar of it
    this.v = 400; // this chunk's run speed, px/s (set for each chunk)
    this.firstInput = null; // x of the first required input of the chunk being built (b.input)
    this.safes = []; // stretches marked as respawn ledges with b.safe: [x0, x1]
    this.rows = []; // rhythmic rows: [x0, x1]
    this.lastLand = null; // where he last comes down in the chunk just built (on its last ledge)
    this.chords = 0; // prize chords placed so far
    this.chunk = 0; // the number of the chunk being built
    this.pick = undefined; // its `pick` option: the branch the level check's greedy pass takes
    this.firstPick = new Map(); // goal group -> the first branch named in it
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

  // px for n beats of the zone's song.
  beats(n) {
    return Math.round(n * this.beat);
  }

  // Seconds of the smallest whole or half beat that is at least
  // max(min, PULSE_MIN).
  pulseSec(min = 0) {
    const half = 30 / this.bpm;
    return Math.ceil(Math.max(min, PULSE_MIN) / half - 1e-9) * half;
  }

  // ...in px: the spacing of a rhythmic row (barrels, treads, critters,
  // bars in sequence), so a row crossed one input a pulse keeps every input
  // on the beat grid.
  pulse(min = 0) {
    return this.sec(this.pulseSec(min));
  }

  // The old name of pulse (its upper bound is no longer used).
  cadence(minSec) {
    return this.pulse(minSec);
  }

  // The tiers over the floor: MID, which a full jump reaches (two thirds of
  // its rise), and HIGH, which it never does (a step or a held bounce gets
  // there).
  get MID() {
    return Math.round(0.66 * flight("full").apex);
  }

  get HIGH() {
    return Math.round(flight("full").apex) + 32;
  }

  // The beat clock every beat floor of a chunk shares (E14): gone for the
  // last CONFIG.beatGap beats of every bar, the gap centred on the middle of
  // a tap hop taken on the bar's last beat.
  beatClock() {
    const hop = flight("tap").t / (60 / this.bpm); // in beats
    return { period: this.meter, on: this.meter - CONFIG.beatGap, offset: +(1 - CONFIG.beatGap / 2 - hop / 2).toFixed(3) };
  }

  // Where he last comes down in the chunk just built, on its last ledge (a
  // card introducing the next chunk shows there).
  get lastLandX() {
    return this.lastLand;
  }

  // A required input made with the feet at x: the first one of a chunk is
  // its firstInputAt. (arcOver records its take-off; chunks that open with
  // something else say so.)
  input(x) {
    if (this.firstInput === null || x < this.firstInput) this.firstInput = Math.round(x);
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
   * Notes spread evenly over the real path of a jump of `kind` ("tap",
   * "full" or seconds held) taken at x0 at this speed, so they show the arc
   * to fly. o: { y: take-off surface, drop: how much lower the landing is,
   * vy: a bounce instead of a press, count, from/to: the part of the flight
   * to cover (fractions), lift: px above the feet (default: mid-body) }.
   * Returns the x where that jump lands. (The older chunks place their arcs
   * this way; notesJump puts them on the beat.)
   */
  notesSpread(x0, kind = "full", o = {}) {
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

  /**
   * Notes on the real path of a move made with the feet at x0, half a beat
   * apart in time (o.every beats) and centred on the flight, so they draw
   * the line to fly and their pickups fall on eighth notes. kind: "tap",
   * "full" (or seconds held), "S" and "L" (a stomp, finger up or held),
   * "BOING", "SLAM", "spring", "springHeld", "balloon", "balloonHeld", or
   * "fling" (o.fling: what b.fling returned; x0 is then the end of the
   * ledge it starts from). o: { y: the surface it starts from (a bounce:
   * the top of what it bounces off), drop: how much lower it comes down
   * (negative: higher), count (default: as many as fit), every (beats),
   * lift: px above the feet (default: mid-body) }. Returns the x where it
   * comes down.
   */
  notesJump(x0, kind = "full", o = {}) {
    const { y = LEDGE_Y, drop = 0, every = 0.5, lift = CONFIG.heroHeight / 2 } = o;
    let pts; // feet [x, y] at the end of every step of the flight
    if (kind === "fling") {
      const f = o.fling;
      pts = f.path.slice(f.rel).map(([px, py]) => [x0 + px, py]);
    } else {
      const [k, vy] = moveOf(kind);
      const f = flight(k, { vy, drop });
      pts = f.path.map((up, i) => [x0 + this.v * (i + 1) * DT, y - up]);
    }
    const T = pts.length * DT;
    const step = (every * 60) / this.bpm;
    const count = o.count ?? Math.floor(T / step + 1e-9) + 1;
    const t0 = (T - (count - 1) * step) / 2;
    for (let i = 0; i < count; i++) {
      const j = Math.min(pts.length - 1, Math.max(0, Math.round((t0 + i * step) / DT) - 1));
      this.add({ type: "note", x: Math.round(pts[j][0]), y: Math.round(pts[j][1] - lift) });
    }
    const last = pts[pts.length - 1];
    return Math.round(kind === "fling" ? last[0] : x0 + this.v * T);
  }

  /**
   * A column of notes down the path of a drop off an edge (o.dive: a dive)
   * that starts with the feet at (x, y), a quarter beat apart in time
   * (o.every beats), at mid-body height, while he is above the floor he
   * comes down on (o.drop px under y; default the floor). Returns the x
   * where he comes down.
   */
  column(x, y, count = 3, o = {}) {
    const { drop = LEDGE_Y - y, dive = false, every = 0.25, lift = CONFIG.heroHeight / 2 } = o;
    const h = createHero(0, 0);
    if (dive) startDive(h);
    const step = (every * 60) / this.bpm;
    let placed = 0;
    let n = 0;
    while (n < 2000) {
      stepHero(h, DT, false, [], 0, {});
      n++;
      if (h.y >= drop) break;
      if (placed < count && n * DT >= (placed + 1) * step - 1e-9) {
        this.add({ type: "note", x: Math.round(x + this.v * n * DT), y: Math.round(y + h.y - lift) });
        placed++;
      }
    }
    return Math.round(x + this.v * n * DT);
  }

  /**
   * A swing at one hook hung o.hx px past the end of a ledge (default
   * 0.45 s of running) at height o.hy, the jump pressed in the middle of the
   * take-offs that catch it (see swing) and held until the release:
   * "bottom" (as he passes under the hook), "sweet" (45 degrees up the far
   * side) or "auto" (held on until the hook throws him). Returns { at, hook:
   * [hx, hy], release, path: feet [x, y] after every step from the press
   * on, rel: the step he let go at, land: where his feet come back down to
   * the ledge's height, mid: where they come down through MID (null if the
   * fling never gets that high), top: the highest point after letting go,
   * t: seconds from letting go to landing }, every x from the ledge's end;
   * null if no take-off catches the hook.
   */
  fling(release = "auto", { hx = this.sec(0.45), hy = HOOK_Y } = {}) {
    const s = this.swing([[hx, hy]]);
    if (!s) return null;
    const r = flingRun(this.v, hx, hy, s.at, release, LEDGE_Y - this.MID);
    if (!r) return null;
    return { ...r, at: s.at, hook: [hx, hy], release, t: (r.path.length - 1 - r.rel) * DT };
  }

  // The jump that crosses a plain gap of width g (drop: how much lower the
  // far side is): a tap if a tap clears it easily, else a full one.
  arcKind(g, drop = 0) {
    return g + Math.max(0, -drop) * 0.5 <= this.hop - 50 ? "tap" : "full";
  }

  // How far before a gap of width g that jump takes off, centred on it.
  arcLead(g, drop = 0) {
    return Math.round((this.flight(this.arcKind(g, drop), { drop }).dist - g) / 2);
  }

  // Notes over a plain gap of width g that starts here (call before gap()):
  // on the arc of arcKind(), centred on the gap. o: { drop, y, count }.
  // Returns the x where that jump lands.
  arcOver(g, o = {}) {
    const { drop = 0, y = LEDGE_Y, count = 4 } = o;
    const kind = this.arcKind(g, drop);
    const span = this.flight(kind, { drop }).dist;
    const x0 = Math.round(this.x + g / 2 - span / 2);
    this.input(x0);
    return this.notesSpread(x0, kind, { y, drop, count });
  }

  // The length of a chunk's last ledge, starting here, that runs on EXIT
  // seconds past `land`, where he last comes down on it (rule 2), and is at
  // least `min` px long.
  runOut(land, min = 0) {
    this.lastLand = Math.round(land);
    return Math.max(Math.round(min), Math.round(land - this.x) + this.sec(EXIT));
  }

  // Where he comes down at the latest after a stomp on a critter standing at
  // x, `up` px above the ledge he comes down to, holding the bounce all the
  // way: the furthest touch (on its top, or on its side as he passes) plus
  // that flight. Its beat hop counts at full height.
  stompLand(x, up = 0) {
    const hw = CONFIG.heroHalfWidth;
    const r = CONFIG.critterRadius;
    let last = x;
    for (let dx = 0; dx <= hw + r - 2; dx += 2) {
      const side = Math.max(0, dx - hw);
      const feet = up + r + 6 + Math.sqrt(Math.max(0, (r - 2) ** 2 - side * side)); // above the ledge
      const f = this.flight("full", { vy: CONFIG.stompVelocity, drop: Math.round(feet) });
      last = Math.max(last, x + dx + f.dist);
    }
    return Math.round(last);
  }

  // Marks [x0, x1] as a rhythmic row: hops one beat after another, which
  // rule 2 lets come straight after a landing. Take-offs in it are held to
  // the cadence instead of the rest (tools/level-check.html reads it).
  row(x0, x1) {
    this.rows.push([Math.round(x0), Math.round(x1)]);
  }

  /**
   * Hooks [[dx, y], ...] hung past the end of a ledge (dx from its end),
   * tried at this speed for take-offs every 8 px (see swingRun): returns
   * { lo, hi } the take-off feet-x range, relative to the ledge's end, that
   * catches every hook when the jump is held on, `land` and `last` the
   * earliest and latest distance from the ledge's end at which such a swing
   * comes back down to the ledge's height, and for the take-off in the
   * middle of the range (`at`, where a fair player presses)
   * `path` (feet positions), `rel` (the step at which the first hook lets
   * go) and `free` (the first step after that at which he may grab again).
   * Null if no take-off catches them all.
   */
  swing(hooks) {
    let lo = null;
    let hi = null;
    let land = Infinity;
    let last = -Infinity;
    for (let at = -this.sec(1.0); at <= this.sec(0.15); at += 8) {
      const s = swingRun(this.v, hooks, at);
      if (s.grabs.length !== hooks.length || s.land === null) continue;
      lo ??= at;
      hi = at;
      land = Math.min(land, s.land);
      last = Math.max(last, s.land);
    }
    if (lo === null) return null;
    const mid = lo + Math.round((hi - lo) / 16) * 8;
    return { ...swingRun(this.v, hooks, mid, true), lo, hi, at: mid, land: Math.round(land), last: Math.round(last) };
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

  // Runs fn() and marks every note it placed as alt: the safe branch of a
  // fork, collected like any other but not part of par. Returns what fn
  // returns.
  alt(fn) {
    const k = this.objects.length;
    const out = fn();
    for (let i = k; i < this.objects.length; i++) {
      const o = this.objects[i];
      if (o.type === "note" || o.type === "notes") o.alt = true;
    }
    return out;
  }

  // A prize chord: three notes PRIZE_STEP apart, one above the other,
  // centred on (x, y). Taking all three is an ENCORE.
  prize(x, y) {
    const chord = this.chords++;
    for (const k of [-1, 0, 1]) this.add({ type: "note", x: Math.round(x), y: Math.round(y + k * PRIZE_STEP), prize: true, chord });
  }

  // A one-way shelf: x its left edge, y its top surface (a respawn point
  // when it is at least respawnRoom(v) long, as a dock is).
  shelf(x, y, w) {
    return this.add({ type: "shelf", x: Math.round(x), y: Math.round(y), w: Math.round(w), h: 18 });
  }

  // A low bar to slide under: x its left edge, w 50-140 px, y its bottom
  // edge (left out: CONFIG.barClearance over the floor under it).
  bar(x, w, y) {
    const o = { type: "bar", x: Math.round(x), w: Math.round(w) };
    if (y !== undefined) o.y = Math.round(y);
    return this.add(o);
  }

  /**
   * A goal marker for the level check's greedy pass (never drawn; the game
   * ignores it): { x, y, kind, group, pick }, kind one of reel, shelf, notes,
   * chord, lever. Goals in one `group` are exclusive branches, `pick` naming
   * the branch each belongs to; the chunk option `pick` says which branch
   * the greedy pass takes (by default the first one named). `wanted` says
   * whether the greedy pass goes for this one.
   */
  goal({ x, y, kind, group, pick }, fn = null) {
    let wanted = true;
    let g = undefined;
    if (group !== undefined) {
      g = `${this.chunk}:${group}`;
      if (!this.firstPick.has(g)) this.firstPick.set(g, pick);
      wanted = (this.pick ?? this.firstPick.get(g)) === pick;
    }
    const o = this.add({ type: "goal", x: Math.round(x), y: Math.round(y), kind, group: g, pick, wanted });
    // fn() places the notes of this branch: they are tagged with it, and
    // the ones on a branch the greedy pass does not take (offPick) are left
    // out of its note target.
    if (fn) {
      const k = this.objects.length;
      fn();
      for (let i = k; i < this.objects.length; i++) {
        const q = this.objects[i];
        if (q.type !== "note" && q.type !== "notes") continue;
        q.branch = g ?? `${this.chunk}:${kind}`;
        if (!wanted) q.offPick = true;
      }
    }
    return o;
  }

  // Marks [x, x + w] as a respawn ledge: the docks, crates and shelves whose
  // top lies along it are safe (he respawns on them, and the pit check
  // counts them) if they are long enough for the run-in (respawnRoom).
  safe(x, w) {
    this.safes.push([Math.round(x), Math.round(x + w)]);
    return this.add({ type: "safe", x: Math.round(x), w: Math.round(w) });
  }

  notesArc(x, y, w, h, count) {
    this.add({ type: "notes", x, y, w, h, count });
  }

  crate(x, h = 80, base = LEDGE_Y, w = 80) {
    this.add({ type: "crate", x, y: base, w, h });
  }
}

const CW = 80; // a standard crate

// A springboard at sx and, where a plain bounce off it has just cleared the
// corner (`extra` seconds later still), a wall of three crates: 240 px, more
// than any jump. A one-crate step stands in front of the wall, where the
// bounce is already over it, so a player who jumps over the board can still
// climb out (a hop up, then a full jump). Returns the wall's x, where a
// plain bounce and a held one come down (feet x), and place(), which adds
// them (call it after the ledge).
function springWallAt(b, sx, extra) {
  const vy = CONFIG.springVelocity;
  const low = flight("tap", { vy });
  const high = flight("full", { vy });
  const hw = CONFIG.heroHalfWidth;
  // The least x of something H px high that a plain bounce clears (it fires
  // on the first step he is 8 px onto the board: allow `late` steps more).
  const over = (H, late) => sx + 8 + hw + b.sec((low.path.findIndex((y) => y >= H + 6) + late) * DT);
  const wall = over(3 * CW, 1) + b.sec(extra);
  const step = Math.max(sx + SPRING_W + 8, over(CW, 2), wall - CW);
  return {
    wall,
    low: sx + 8 + b.sec(low.t),
    high: sx + 8 + b.sec(high.t),
    place() {
      b.add({ type: "spring", x: sx, y: LEDGE_Y });
      if (wall - step >= 40) b.crate(step, 80, LEDGE_Y, wall - step);
      for (let k = 0; k < 3; k++) b.crate(wall, 80, LEDGE_Y - k * CW);
    },
  };
}

// The ledge a hook swing starts from (s: b.swing()): at least a second long,
// and long enough that the press (in the middle of the take-offs that work)
// comes REST after `land`, where he came down on it. Returns its end.
function hookLedge(b, land, s) {
  return b.ledge(Math.max(b.sec(1.0), Math.round(land + b.sec(REST) - s.at) - b.x)).x1;
}

// The far ledge: it starts `margin` before the earliest landing of the
// swing and runs on EXIT past the latest.
function hookExit(b, x1, s, margin) {
  b.gap(s.land - margin);
  b.ledge(b.runOut(x1 + s.last, margin + b.sec(0.8)));
}

// Each chunk: (builder, difficulty 0..1, options) => void. The builder's x
// is the end of the previous ledge on entry and must be the end of a ledge
// on exit; b.v is the chunk's run speed.
export const CHUNKS = {
  start(b) {
    b.add({ type: "deco", kind: "stack", x: 30, y: LEDGE_Y });
    b.lastLand = 0;
    b.ledge(b.sec(2.4), { dress: false });
    b.add({ type: "deco", kind: b.decoKinds[0], x: 300, y: LEDGE_Y });
    b.notesRow(b.sec(1.1), LEDGE_Y - 50, b.sec(0.7), 4);
  },

  // Two easy gaps between short ledges, with the arc to fly in notes.
  warmup(b, d) {
    for (let i = 0; i < 2; i++) {
      const g = b.jumpGap(d * 0.5);
      const land = b.arcOver(g);
      b.gap(g);
      b.ledge(b.runOut(land, b.sec(lerp(1.25, 1.0, d))));
    }
  },

  // Crate steps: hop up one crate, up to two, and down the far side. Each
  // step is a beat long, so the hops keep time (a rhythmic row).
  crateSteps(b, d) {
    const g = b.jumpGap(d * 0.6);
    const land = b.arcOver(g);
    b.gap(g);
    const cw = Math.max(CW, Math.round(b.cadence(0.45, 0.6) / 2)); // two crates make a step
    const down = d > 0.4 ? cw : 0;
    const x0 = b.x;
    // The hop onto the first step takes off REST after the landing.
    let X = x0 + b.sec(1.0);
    X += Math.max(0, land + b.sec(REST) - b.takeoffOnto(X, 70));
    // He runs off the top step (and the step down) to the dock: the ledge
    // runs on EXIT past where he comes down.
    const touch = X + 3 * cw + down + CONFIG.heroHalfWidth + b.sec(fallTime(down ? 70 : 140));
    b.ledge(b.runOut(touch), { dress: false });
    b.row(X, X + 2 * cw + CONFIG.heroHalfWidth);
    b.crate(X, 70, LEDGE_Y, cw);
    b.crate(X + cw, 70, LEDGE_Y, cw);
    b.crate(X + 2 * cw, 70, LEDGE_Y, cw);
    b.crate(X + 2 * cw, 70, LEDGE_Y - 70, cw);
    if (down) b.crate(X + 3 * cw, 70, LEDGE_Y, cw);
    b.notesSpread(b.takeoffOnto(X, 70), "tap", { drop: -70, count: 3 });
    b.notesSpread(b.takeoffOnto(X + 2 * cw, 70), "tap", { y: LEDGE_Y - 70, drop: -70, count: 3 });
  },

  // Bobbing barrels over the water, one jump each: tap hops a beat apart,
  // or (o.leap) full jumps a beat and a half apart, to teach the hold.
  // They bob on the music clock in a swell that travels with the hero: each
  // barrel is one jump's time (in beats) behind the one before, so every
  // barrel he lands on is at the height the one he left was at, whenever he
  // comes.
  // Barrels are narrow (76-84 px), so a row is only fair up to
  // CONFIG.barrelMaxSpeed: the level runs no faster over it (MAX_SPEED), and
  // the pitch never drops under one hop and a moment on the barrel.
  barrelRun(b, d, o = {}) {
    const n = o.count ?? 3 + Math.round(d * 2);
    const kind = o.leap ? "full" : "tap";
    const w = Math.round(lerp(84, 76, d));
    const by = 540; // barrel tops bob around this
    const bob = Math.round(lerp(10, 18, d));
    const period = CONFIG.moverBeats.barrel; // beats
    const phase0 = b.r() * period;
    const hang = flight(kind).t + 0.02;
    const pitch = Math.max(o.leap ? b.cadence(0.7, 0.8) : b.cadence(0.45, 0.6), b.sec(hang));
    const on = b.flight(kind, { drop: by - LEDGE_Y }).dist;
    const off = b.flight(kind, { drop: LEDGE_Y - by }).dist;
    // Take off just before the ledge's end to land mid-barrel.
    let x = b.x + on - w / 2 - b.sec(0.05);
    b.input(x + w / 2 - on);
    b.notesSpread(x + w / 2 - on, kind, { drop: by - LEDGE_Y, count: 3 });
    b.row(x, x + (n - 1) * pitch + w + CONFIG.heroHalfWidth);
    for (let i = 0; i < n; i++) {
      const phaseBeats = (((phase0 - (i * pitch) / b.beat) % period) + period) % period;
      b.add({ type: "barrel", x: Math.round(x), y: by, w, bob, phaseBeats: +phaseBeats.toFixed(3) });
      b.notesSpread(x + w / 2, kind, { y: by, drop: i < n - 1 ? 0 : LEDGE_Y - by, count: 3 });
      if (i < n - 1) x += pitch;
    }
    // The ledge starts where a jump from the last barrel's middle comes down
    // a little early.
    const land = x + w / 2 + off;
    b.x = Math.round(land - b.sec(0.2));
    b.ledge(b.runOut(land, b.sec(1.1)));
  },

  // A critter on the dock (two side by side when harder): jump high over,
  // stomp or whistle. A full jump over them takes off REST (and the stomp
  // lead) after the landing.
  critterDock(b, d) {
    const g = b.jumpGap(d * 0.7);
    const land = b.arcOver(g);
    b.gap(g);
    const two = d > 0.5;
    const sp = two ? b.sec(0.24) : 0;
    const half = Math.round(b.leap / 2);
    const x0 = b.x;
    const mid = Math.max(x0 + b.sec(1.0) + sp / 2, land + b.sec(REST + STOMP_LEAD) + half); // the middle of the pair
    const cx = Math.round(mid - sp / 2);
    b.ledge(b.runOut(Math.max(mid + half, b.stompLand(cx + sp))));
    b.add({ type: "critter", x: cx, y: LEDGE_Y });
    if (two) b.add({ type: "critter", x: cx + sp, y: LEDGE_Y });
    b.notesSpread(Math.round(mid - half), "full", { count: 3, from: 0.3, to: 0.7 });
  },

  // A critter on a crate, then one on the ground: a full jump over each (or
  // a stomp), the second REST after the first comes down.
  critterCrate(b, d) {
    const g = b.jumpGap(d * 0.7);
    const land = b.arcOver(g);
    b.gap(g);
    const half = Math.round(b.leap / 2);
    const x0 = b.x;
    const c1 = Math.max(x0 + b.sec(1.0) + CW / 2, land + b.sec(REST + STOMP_LEAD) + half); // the crate's middle
    const c2 = Math.max(c1 + half, b.stompLand(c1, 80)) + b.sec(REST + STOMP_LEAD) + half;
    b.ledge(b.runOut(Math.max(c2 + half, b.stompLand(c2))));
    const X = Math.round(c1 - CW / 2);
    b.crate(X, 80);
    b.add({ type: "critter", x: X + CW / 2, y: LEDGE_Y - 80 });
    b.add({ type: "critter", x: Math.round(c2), y: LEDGE_Y });
    b.notesSpread(Math.round(c1 - half), "full", { count: 4, from: 0.25, to: 0.75 });
  },

  // Two drifting rafts between ledges. Each is long enough to come down on
  // it, run REST and take off again, wherever the current has carried it.
  raftHop(b, d) {
    const drift = Math.round(lerp(16, 26, d));
    const ry = 570;
    const g = b.jumpGap(lerp(0.1, 0.45, d));
    for (let i = 0; i < 2; i++) {
      const land = b.arcOver(g, { y: i === 0 ? LEDGE_Y : ry, drop: i === 0 ? ry - LEDGE_Y : 0, count: 3 });
      b.gap(g);
      const out = b.arcLead(g, i === 0 ? 0 : LEDGE_Y - ry); // the take-off off this raft
      const rw = Math.max(170, Math.round(land - b.x) + b.sec(REST) + out + 2 * drift);
      const phaseBeats = (((i * 2.1 + b.r()) / TAU) * CONFIG.moverBeats.raft) % CONFIG.moverBeats.raft;
      b.add({ type: "raft", x: b.x, y: ry, w: rw, drift, phaseBeats: +phaseBeats.toFixed(3) });
      b.x += rw;
    }
    const land = b.arcOver(g, { y: ry, drop: LEDGE_Y - ry, count: 3 });
    b.gap(g);
    b.ledge(b.runOut(land, b.sec(1.1)));
  },

  // A pyramid of crates: one high jump onto the top, or hop and hop (a
  // rhythmic row).
  crateStack(b, d) {
    const g = b.jumpGap(d * 0.6);
    const land = b.arcOver(g);
    b.gap(g);
    const x0 = b.x;
    let X = x0 + b.sec(1.05);
    X += Math.max(0, land + b.sec(REST) - b.takeoffOnto(X + CW, 160, "full"));
    // Off the top he drops onto the last crate or past it to the dock: the
    // ledge runs on EXIT past the later of the two.
    const hw = CONFIG.heroHalfWidth;
    const touch = Math.max(X + 2 * CW + hw + b.sec(fallTime(160)), X + 3 * CW + hw + b.sec(fallTime(80)));
    b.ledge(b.runOut(touch), { dress: false });
    b.row(X, X + CW + hw);
    b.crate(X, 80);
    b.crate(X + CW, 80);
    b.crate(X + CW, 80, LEDGE_Y - 80);
    b.crate(X + 2 * CW, 80);
    b.notesSpread(b.takeoffOnto(X + CW, 160, "full"), "full", { drop: -160, count: 3, from: 0.3, to: 0.8 });
  },

  // ---- Instrument set pieces.

  tubaPickup(b) {
    const g = b.jumpGap(0.25);
    const land = b.arcOver(g);
    b.gap(g);
    const { x0 } = b.ledge(b.runOut(land, b.sec(1.4)));
    b.add({ type: "power", kind: "tuba", x: x0 + b.sec(0.65), y: 470 });
  },

  // The washboard: dash through a row of critters (WHAM!). The dash ends
  // on this chunk's run-out, so the next chunk is played at its own speed.
  dashRun(b) {
    const g = b.jumpGap(0.3);
    b.lastLand = b.arcOver(g);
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
    const land = b.arcOver(g);
    b.gap(g);
    const at = b.sec(1.0);
    const { x0 } = b.ledge(b.runOut(land, at + b.sec(0.7)), { dress: false });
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
    const vy = CONFIG.springVelocity;
    const low = flight("tap", { vy });
    const high = flight("full", { vy });
    const x0 = b.x;
    const sx = x0 + b.sec(1.0);
    const w = springWallAt(b, sx, 0.1);
    b.ledge(b.runOut(w.high, w.wall + CW + b.sec(1.0) - x0), { dress: false });
    w.place();
    b.notesSpread(sx + 8, "tap", { vy, count: 4, from: 0.1, to: 0.6 });
    b.goal({ ...b.add({ type: "reel", x: sx + 8 + b.sec(high.tApex), y: Math.round(LEDGE_Y - (low.apex + high.apex) / 2 - 20) }), kind: "reel" });
  },

  // A critter to flip with a whistle and bounce off; the reel floats at the
  // top of that bounce. Jumped over or bounced off, he comes down EXIT
  // before the ledge ends.
  reelBounce(b) {
    const g = b.jumpGap(0.3);
    const land = b.arcOver(g);
    b.gap(g);
    const half = Math.round(b.leap / 2);
    const x0 = b.x;
    const cx = Math.max(x0 + b.sec(1.1), land + b.sec(REST) + half);
    const feet = LEDGE_Y - 2 * CONFIG.critterRadius + 2; // standing on a flipped critter
    const vy = CONFIG.critterBounceVelocity;
    const bounce = b.flight("full", { vy, drop: LEDGE_Y - feet }).dist;
    b.ledge(b.runOut(cx + Math.max(half, bounce), cx - x0 + b.sec(1.2)));
    b.add({ type: "critter", x: cx, y: LEDGE_Y });
    const f = flight("tap", { vy });
    b.goal({ ...b.add({ type: "reel", x: cx + b.sec(f.tApex), y: Math.round(feet - f.apex - 24) }), kind: "reel" });
  },

  // A tutorial card (E17): { text, desktop, teach }, teach the input it
  // waits for (tap, hold, whistle, slide, dive or hook). It shows where he
  // last comes down in the chunk before (b.lastLandX: not while that chunk
  // still asks for something), and buildFromChunks stretches the next
  // chunk's run-in so that chunk's first input comes CARD_LEAD after it.
  // o.x puts the card at a fixed x instead. Returns the card.
  hint(b, d, o) {
    const card = { type: "hint", text: o.text, desktop: o.desktop ?? o.text };
    if (o.teach) card.teach = o.teach;
    if (o.x !== undefined) return b.add({ ...card, x: o.x, fixed: true });
    const land = b.lastLand ?? b.x - b.sec(EXIT);
    return b.add({ ...card, x: Math.round(land) });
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
    // The cargo stack is drawn 75 px either side of its x: the notes start past it.
    b.add({ type: "deco", kind: "stack", x: x0 + 120, y: LEDGE_Y });
    b.notesRow(x0 + Math.max(b.sec(0.2), 120 + 75 + 30), LEDGE_Y - 50, b.sec(0.35), 3);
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
    const land = b.arcOver(g);
    b.gap(g);
    const hx = b.sec(0.45);
    const s = b.swing([[hx, HOOK_Y]]);
    const x1 = hookLedge(b, land, s);
    b.add({ type: "hook", x: x1 + hx, y: HOOK_Y });
    b.notesPath(s.path, x1, { from: 0.42, to: 0.92, count: 5 });
    hookExit(b, x1, s, Math.round(lerp(b.sec(0.32), b.sec(0.14), d)));
  },

  // Two hooks in a row: the second hangs where he can catch it as soon as
  // the first has flung him, if he holds on (or lets go and grabs again).
  hookChain(b, d) {
    const g = b.jumpGap(d * 0.5);
    const land = b.arcOver(g);
    b.gap(g);
    const h1 = [b.sec(0.45), HOOK_Y];
    const one = b.swing([h1]);
    const [fx] = one.path[one.free];
    const h2 = [Math.round(fx + lerp(150, 175, d)), HOOK_Y];
    const s = b.swing([h1, h2]);
    const x1 = hookLedge(b, land, s);
    b.add({ type: "hook", x: x1 + h1[0], y: HOOK_Y });
    b.add({ type: "hook", x: x1 + h2[0], y: HOOK_Y });
    b.notesPath(s.path.slice(s.rel), x1, { from: 0.05, to: 0.9, count: 6 });
    hookExit(b, x1, s, Math.round(lerp(b.sec(0.32), b.sec(0.14), d)));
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
    const first = b.x;
    let land = 0;
    for (let i = 0; i < n; i++) {
      b.add({ type: "crumble", x: b.x, y: LEDGE_Y, w });
      b.x += w;
      if (i === n - 1) b.row(first, b.x + CONFIG.heroHalfWidth); // the hops off them keep the beat
      const gg = i < n - 1 ? g : b.jumpGap(d * 0.5);
      land = b.arcOver(gg, { count: i < n - 1 ? 2 : 3 });
      b.gap(gg);
    }
    b.ledge(b.runOut(land, b.sec(1.0)));
  },

  // A springboard launches you over a tall wall of crates (no input needed;
  // the notes show the arc). He comes down EXIT before the ledge ends.
  springWall(b, d) {
    const g = b.jumpGap(d * 0.5);
    b.arcOver(g);
    b.gap(g);
    const vy = CONFIG.springVelocity;
    const x0 = b.x;
    const sx = x0 + b.sec(lerp(0.9, 0.7, d));
    const w = springWallAt(b, sx, 0.06);
    // A held bounce flies further: the ledge runs on EXIT past it too.
    b.ledge(b.runOut(w.high), { dress: false });
    w.place();
    b.notesSpread(sx + 8, "tap", { vy, count: 5, from: 0.12, to: 0.88 });
  },

  // Paint strokes on the beat clock (E14, b.beatClock): they blink out
  // together for half a beat once a bar, in the middle of a tap hop taken
  // on the bar's last beat, and tremble half a beat before. A hop gap onto
  // them, strokes two beats apart with a short gap between them, and a hop
  // gap off them. Whenever they tremble there is a fair way to be in the
  // air through the blink wherever he is: a tap that comes down on the
  // same stroke, or a held jump on to the next one. (The plan's strokes
  // one beat apart left no fair timing at some arrival phases, and the old
  // steps three beats apart, with full gaps between them, neither once the
  // blink became half a beat; see the stage report.)
  beatSteps(b, d) {
    const n = 2 + Math.round(d);
    const pitch = b.beats(2);
    const g = b.sec(STROKE_GAP);
    const hop = b.sec(HOP_GAP); // the hop gaps on and off
    b.arcOver(hop);
    b.gap(hop);
    const first = b.x;
    const clock = b.beatClock();
    let land = 0;
    for (let i = 0; i < n; i++) {
      b.add({ type: "beat", x: b.x, y: LEDGE_Y, w: pitch - g, ...clock });
      b.x += pitch - g;
      if (i === n - 1) b.row(first, b.x + CONFIG.heroHalfWidth); // hops on the beat
      const gg = i < n - 1 ? g : hop;
      land = b.arcOver(gg, { count: i < n - 1 ? 2 : 3 });
      b.gap(gg);
    }
    b.ledge(b.runOut(land, b.sec(1.0)));
  },

  // Platforms riding up and down on chains, a hop apart, on the music
  // clock. They move in a swell that travels with the hero (each one hop's
  // time, in beats, behind the one before), so every lift he lands on is
  // where the last one was.
  liftHop(b, d) {
    const n = 2 + Math.round(d);
    const w = Math.max(160, b.sec(0.38));
    const range = Math.round(lerp(36, 64, d));
    const period = CONFIG.moverBeats.lift; // beats
    const baseY = 480;
    const pitch = Math.max(w + 60, b.cadence(0.6, 0.8));
    const g0 = b.jumpGap(lerp(0.2, 0.5, d));
    b.arcOver(g0, { drop: baseY - LEDGE_Y, count: 3 });
    b.gap(g0);
    const phase0 = b.r() * period;
    const first = b.x;
    for (let i = 0; i < n; i++) {
      const phaseBeats = (((phase0 - (i * pitch) / b.beat) % period) + period) % period;
      b.add({ type: "lift", x: b.x, y: baseY, w, range, phaseBeats: +phaseBeats.toFixed(3) });
      if (i === n - 1) break;
      b.x += w;
      b.arcOver(pitch - w, { y: baseY, count: 3 });
      b.x += pitch - w;
    }
    b.x += w;
    b.row(first, b.x + CONFIG.heroHalfWidth); // a hop a beat or so apart
    const g1 = b.jumpGap(lerp(0.2, 0.5, d));
    const land = b.arcOver(g1, { y: baseY, drop: LEDGE_Y - baseY, count: 3 });
    b.gap(g1);
    b.ledge(b.runOut(land, b.sec(1.0)));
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
    const land = b.arcOver(g);
    b.gap(g);
    // The first balloon is where a full jump from just before the ledge's
    // end comes down on it; that jump comes REST after the landing.
    const { x1 } = b.ledge(Math.max(b.sec(0.9), Math.round(land - b.x) + b.sec(REST + 0.12)));
    const t0 = x1 - b.sec(0.12);
    let mid = b.notesSpread(t0, "full", { drop: -rise, count: 3 });
    const first = Math.round(mid - 28);
    for (let i = 0; i < n; i++) {
      b.add({ type: "balloon", x: Math.round(mid - 28), y: top });
      if (i === n - 1) break;
      const kind = d >= 0.6 && i === n - 2 ? "full" : "tap";
      mid = b.notesSpread(mid, kind, { vy, y: top, count: 3 });
    }
    b.row(first, mid + 28 + CONFIG.heroHalfWidth); // bounce after bounce
    // Down from the last one to a ledge, which runs on EXIT past where a
    // held bounce comes down too (a player still holding from the bounce
    // before flies further).
    const end = b.notesSpread(mid, "tap", { vy, y: top, drop: rise, count: 3 });
    const held = mid + b.flight("full", { vy, drop: rise }).dist;
    b.x = Math.round(end - b.sec(0.3));
    b.ledge(b.runOut(Math.max(end, held), b.sec(1.1)));
  },

  // A hall with floating ghosts at head height: whistle to spook them (and
  // collect the notes under them), or jump high over them.
  // Each ghost is a jump or a whistle of its own: a full jump over one
  // takes off REST after the landing before it, and the ledge runs on EXIT
  // past the last landing (with 40 px to spare before a ghost and 60 after
  // the second: room the ghosts once took swaying sideways; they now only
  // bob on the beat). A pair is too far apart for one whistle; two whistles
  // a cooldown apart still fit.
  ghostHall(b, d) {
    const g = b.jumpGap(d * 0.6);
    const land = b.arcOver(g);
    b.gap(g);
    const two = d > 0.5;
    const half = Math.round(b.leap / 2);
    const x0 = b.x;
    const gx = Math.max(x0 + b.sec(1.0), land + b.sec(REST) + half + 40);
    const sp = two ? 2 * half + b.sec(REST) + 40 + 60 : 0;
    b.ledge(b.runOut(gx + sp + (two ? 60 : 40) + half));
    b.add({ type: "ghost", x: gx, y: 450 });
    b.notesRow(gx - b.sec(0.3), 470, b.sec(0.6), 4);
    if (two) {
      b.add({ type: "ghost", x: gx + sp, y: 450 });
      b.notesRow(gx + sp - b.sec(0.3), 470, b.sec(0.6), 4);
    }
  },

  // The bass drum: BOOM the wall of crates (and the critter past it) away.
  // Without the drum: up and over the wall, then REST before the jump over
  // the critter.
  drumWall(b) {
    const g = b.jumpGap(0.3);
    b.arcOver(g);
    b.gap(g);
    const half = Math.round(b.leap / 2);
    const lead = b.sec(0.5);
    const wall = lead + b.sec(1.1);
    const touch = wall + 90 + CONFIG.heroHalfWidth + b.sec(fallTime(160)); // off the wall's top
    const crit = Math.max(wall + 90 + b.sec(0.8), touch + b.sec(REST) + half);
    const { x0 } = b.ledge(b.runOut(b.x + crit + half), { dress: false });
    b.add({ type: "power", kind: "drum", x: x0 + lead, y: 470 });
    b.add({ type: "crate", x: x0 + wall, y: LEDGE_Y, w: 90, h: 90, breakable: true });
    b.add({ type: "crate", x: x0 + wall, y: LEDGE_Y - 90, w: 90, h: 70, breakable: true });
    b.add({ type: "critter", x: x0 + crit, y: LEDGE_Y });
    b.notesRow(x0 + wall - b.sec(0.1), 470, 90 + b.sec(0.2), 3);
  },

  // The slide trombone: a gap far too wide to jump, glided across.
  // The card shows as he takes the power, HINT_LEAD before the middle of
  // the take-offs that make it. The power runs out on the far ledge, so the
  // next chunk is played with plain jumps.
  tromboneGap(b) {
    const g = b.jumpGap(0.3);
    const land = b.arcOver(g);
    b.gap(g);
    const x0 = b.x;
    const pick = Math.max(x0 + b.sec(0.5), land + b.sec(0.2));
    // A jump held all the way glides this far; the gap takes about two thirds of it.
    const glide = b.flight("full", { glide: true });
    const gap = Math.max(Math.round(b.leap * 1.45), Math.round(glide.dist * 0.65));
    const card = pick + b.sec(0.05);
    const at = card + b.sec(HINT_LEAD); // the middle of the take-offs that make it
    const x1 = at + Math.round((glide.dist - gap) / 2);
    b.ledge(x1 - x0);
    b.add({ type: "power", kind: "trombone", x: pick, y: 470 });
    b.add({ type: "hint", x: card, text: "JUMP, THEN HOLD TO GLIDE", desktop: "JUMP, THEN HOLD SPACE TO GLIDE" });
    b.notesRow(pick + b.sec(0.5), LEDGE_Y - 50, b.sec(1.0), 4);
    const f = flight("full", { glide: true });
    b.notesPath(f.path.map((y, k) => [b.v * (k + 1) * DT, LEDGE_Y - y]), at, { from: 0.2, to: 0.85, count: 6 });
    b.gap(gap);
    // A glide held all the way from the last moment lands on it, and the
    // power runs out on it.
    b.ledge(b.runOut(x1 + glide.dist, pick + b.sec(CONFIG.powerTime.trombone + 0.4) - b.x));
  },

  // A hook over a gap; the reel floats at the top of the fling.
  reelHook(b) {
    const g = b.jumpGap(0.3);
    const land = b.arcOver(g);
    b.gap(g);
    const hx = b.sec(0.45);
    const s = b.swing([[hx, HOOK_Y]]);
    const x1 = hookLedge(b, land, s);
    b.add({ type: "hook", x: x1 + hx, y: HOOK_Y });
    b.notesPath(s.path.slice(0, s.rel), x1, { from: 0.45, to: 0.95, count: 3 });
    const top = s.path.slice(s.rel).reduce((a, p) => (p[1] < a[1] ? p : a));
    b.goal({ ...b.add({ type: "reel", x: Math.round(x1 + top[0]), y: Math.round(top[1] - CONFIG.heroHeight / 2) }), kind: "reel" });
    hookExit(b, x1, s, b.sec(0.25));
  },

  // ---- Bench pieces for the new parts (tests and screenshots; not placed
  // in any level yet).

  // Low bars to slide under, the first a REST after the landing; with
  // d > 0.5 the second is a long one, a short tunnel.
  barRow(b, d) {
    const g = b.jumpGap(d * 0.5);
    const land = b.arcOver(g);
    b.gap(g);
    const hw = CONFIG.heroHalfWidth;
    const x0 = b.x;
    const w1 = 90;
    const w2 = d > 0.5 ? 140 : 90;
    // The slide starts about half a slide before the bar.
    const bx1 = Math.max(x0 + b.sec(1.0), land + b.sec(REST + CONFIG.slideTime / 2) + hw);
    const bx2 = bx1 + w1 + b.sec(CONFIG.slideTime + REST);
    b.ledge(b.runOut(bx2 + w2 + hw, bx2 + w2 - x0 + b.sec(1.0)), { dress: false });
    for (const [x, w] of [[bx1, w1], [bx2, w2]]) {
      b.bar(x, w);
      b.notesRow(x - 10, LEDGE_Y - 24, w + 20, 3);
    }
  },

  // An upper route: a wide shelf a full jump up (safe, so he can respawn on
  // it), with notes along it and a prize chord over its far end; the low
  // road runs on under it with fewer notes (alt: the safe branch).
  shelfHop(b, d) {
    const g = b.jumpGap(d * 0.5);
    const land = b.arcOver(g);
    b.gap(g);
    const up = 140;
    const x0 = b.x;
    let X = x0 + b.sec(1.0);
    X += Math.max(0, land + b.sec(REST) - b.takeoffOnto(X, up, "full"));
    const w = Math.max(respawnRoom(b.v), b.sec(1.1));
    const hw = CONFIG.heroHalfWidth;
    const touch = X + w + hw + b.sec(fallTime(up)); // off its end, down to the floor
    b.ledge(b.runOut(touch), { dress: false });
    b.shelf(X, LEDGE_Y - up, w);
    b.notesSpread(b.takeoffOnto(X, up, "full"), "full", { drop: -up, count: 3, from: 0.3, to: 0.8 });
    b.notesRow(X + b.sec(0.15), LEDGE_Y - up - 50, w - b.sec(0.4), 4);
    b.prize(X + w - b.sec(0.15), LEDGE_Y - up - 60);
    b.goal({ x: X + w / 2, y: LEDGE_Y - up, kind: "shelf", group: "road", pick: "high" });
    b.alt(() => b.notesRow(X + b.sec(0.2), LEDGE_Y - 50, w - b.sec(0.4), 3));
    b.goal({ x: X + w / 2, y: LEDGE_Y, kind: "notes", group: "road", pick: "low" });
  },

  // ---- Core pieces of the campaign plan (its section 2.2), written with
  // the beat helpers. Bench pieces for now: the level stage places them.

  // The conga line: critters a finger-up stomp (S) or a held one (L) apart,
  // so landing on the first plays the chain. Safe: a whistle (or a hop over
  // each); greedy: the stomps, and the prize chord at the top of the last
  // bounce. Hop gap @0-0.35, first critter @1.1.
  //   d < 0.25    two critters an S apart, then clear floor
  //   d 0.25-0.4  a third 1.8 s past the first (a held bounce, then 0.45 s)
  //   d 0.4-0.9   S, L (a finger-up bounce off the second lands short of the third)
  //   d >= 0.9    S, L, S, each critter on its own post over water
  stompRow(b, d) {
    const up = 2 * CONFIG.critterRadius - 2; // his feet meet a critter's head this high
    const vy = CONFIG.stompVelocity;
    const S = b.flight("tap", { vy }).t; // contact to contact, finger up
    const L = b.flight("full", { vy }).t; // ...held
    const x0 = b.x;
    const g = b.sec(0.35);
    b.arcOver(g, { count: 2 });
    b.gap(g);
    const steps = d < 0.25 ? [S] : d < 0.4 ? [S, 1.8 - S] : d < 0.9 ? [S, L] : [S, L, S];
    // The first critter @1.1, or REST and a body's width past where a held
    // jump over the gap comes down, if that is later (rule 2 for the whistle
    // or hop the safe line answers it with).
    const held = x0 + Math.round(g / 2 + b.leap / 2);
    const half = 85; // d >= 0.9: each critter's post is 170 px wide...
    const pg = b.sec(0.2); // ...with a little hop between
    let c1 = Math.max(x0 + b.sec(1.1), held + b.sec(REST) + CONFIG.heroHalfWidth + CONFIG.critterRadius);
    if (d >= 0.9) c1 = Math.max(c1, held + b.sec(REST) + b.arcLead(pg) + pg + half); // the hop onto the first post too
    const cs = [c1];
    for (const s of steps) cs.push(cs[cs.length - 1] + b.sec(s));
    const last = cs[cs.length - 1];
    // Where he comes down at the latest: a held stomp or a held BOING off the last.
    const boing = b.flight("full", { vy: CONFIG.critterBounceVelocity, drop: up }).dist;
    const out = Math.max(b.stompLand(last), last + CONFIG.critterRadius + boing);
    const end = x0 + b.sec(d >= 0.9 ? 3.4 : d >= 0.25 && d < 0.4 ? 4.0 : 3.0);
    if (d < 0.9) {
      b.ledge(b.runOut(out, end - b.x), { dress: false });
    } else {
      // Posts over water.
      b.ledge(cs[0] - half - pg - b.x, { dress: false });
      for (const c of cs) {
        b.x = c - half;
        b.ledge(2 * half, { dress: false });
      }
      b.row(cs[0] - half - pg, b.x); // post to post, one input a bounce
      b.gap(pg);
      b.ledge(b.runOut(out, end - b.x), { dress: false });
    }
    for (const c of cs) b.add({ type: "critter", x: c, y: LEDGE_Y });
    // Notes: 2 on each S arc, 3 on each L arc; the chord at the top of the
    // last bounce (finger up).
    for (let i = 0; i < steps.length; i++) {
      const long = steps[i] > S + 0.01;
      const down = d >= 0.25 && d < 0.4 && i === 1; // the held bounce comes down on the floor
      b.notesJump(cs[i], long ? "L" : "S", { y: LEDGE_Y - up, drop: down ? up : 0, count: long ? 3 : 2 });
    }
    const top = b.flight("tap", { vy });
    const cx = last + b.sec(top.tApex);
    const cy = LEDGE_Y - up - top.apex - CONFIG.heroHeight / 2;
    b.prize(cx, cy);
    b.goal({ x: cx, y: cy, kind: "chord" });
  },

  // Duck the beams: bar 1 @0.9, bar 2 one pulse (0.75 s or more) later.
  // Safe: a slide under each. Greedy (d >= 0.4): slide under the first,
  // hop for the chord between them, and dive: the roll carries him under
  // the second. d < 0.4: 1.1 s apart, no chord; d >= 0.8: the second bar is
  // a 0.7 s tunnel taken in one slide.
  slideBars(b, d) {
    const hw = CONFIG.heroHalfWidth;
    const x0 = b.x;
    const bx1 = x0 + b.sec(0.9);
    const bars = [[bx1, 60]];
    const bx2 = bx1 + (d < 0.4 ? b.sec(1.1) : b.pulse(0.75));
    if (d < 0.8) bars.push([bx2, 90]);
    else {
      const len = b.sec(0.7);
      const n = Math.ceil(len / 140);
      for (let k = 0; k < n; k++) {
        const a = Math.round((k * len) / n);
        bars.push([bx2 + a, Math.round(((k + 1) * len) / n) - a]);
      }
    }
    const [lx, lw] = bars[bars.length - 1];
    b.input(bx1 - hw - b.sec(CONFIG.slideTime / 2));
    b.ledge(b.runOut(lx + lw + hw, x0 + b.sec(2.6) - b.x), { dress: false });
    for (const [x, w] of bars) b.bar(x, w);
    // A pair of notes at slide height under the first bar and under the second.
    for (const [x, w] of [bars[0], bars[1]]) b.notesRow(x + Math.round(w / 2) - 17, LEDGE_Y - 20, 34, 2);
    if (d >= 0.4) {
      // The chord at the top of a tap hop taken as he comes out from under bar 1.
      const f = b.flight("tap");
      const cx = bx1 + 60 + hw + b.sec(0.1 + f.tApex);
      const cy = LEDGE_Y - f.apex - CONFIG.heroHeight / 2;
      b.prize(cx, cy);
      b.goal({ x: cx, y: cy, kind: "chord" });
    }
  },

  // Over the crate, under the beam, again. Crate 1 @0.6; bar 1 one
  // pulse(c + 0.45) after the crate's face, c its clearance (running over
  // it and the drop off it), so a slide's window stays open 0.45 s after the
  // landing; crate 2 one pulse(0.6) after bar 1; from d 0.7 a second bar
  // spaced like the first; from d 0.9 a critter after it. Safe: T, S, T
  // (T, S, T, S). Greedy: land on each crate, hop again from its top for
  // the chord, and dive: the roll carries him under the bar (no chord on
  // crate 1 below d 0.4).
  jumpSlide(b, d) {
    const hw = CONFIG.heroHalfWidth;
    const BW = 60;
    const x0 = b.x;
    const c = (CW + 2 * hw) / b.v + fallTime(80);
    const four = d >= 0.7;
    const cx1 = x0 + b.sec(0.6);
    const bx1 = cx1 + b.pulse(c + 0.45);
    const cx2 = bx1 + b.pulse(0.6);
    const bx2 = four ? cx2 + b.pulse(c + 0.45) : null;
    const tap = b.flight("tap");
    const off = b.flight("tap", { drop: 80 }); // a hop from a crate's top down to the floor
    // The tap over a crate, centred on it.
    const over = (cx) => Math.round(cx + CW / 2 - tap.dist / 2);
    b.input(over(cx1));
    let land = cx2 + CW + hw + b.sec(CONFIG.coyoteTime) + off.dist; // the latest: a hop off crate 2's far edge
    let critter = null;
    if (four) land = Math.max(land, bx2 + BW + hw);
    if (d >= 0.9) {
      critter = bx2 + BW + hw + b.sec(REST + STOMP_LEAD) + Math.round(b.leap / 2);
      land = Math.max(critter + Math.round(b.leap / 2), b.stompLand(critter));
    }
    b.ledge(b.runOut(land, x0 + b.sec(four ? 4.4 : 3.6) - b.x), { dress: false });
    b.crate(cx1);
    b.crate(cx2);
    b.bar(bx1, BW);
    if (four) b.bar(bx2, BW);
    if (critter !== null) b.add({ type: "critter", x: critter, y: LEDGE_Y });
    // Notes: the tap arc over each crate (alt: the safe line's), a pair
    // under each bar, a chord over each crate hop (only crate 2 below d 0.4).
    for (const cx of [cx1, cx2]) b.alt(() => b.notesJump(over(cx), "tap", { count: 2 }));
    for (const x of four ? [bx1, bx2] : [bx1]) b.notesRow(x + BW / 2 - 17, LEDGE_Y - 20, 34, 2);
    for (const cx of d < 0.4 ? [cx2] : [cx1, cx2]) {
      const px = cx + CW / 2 + b.sec(tap.tApex);
      const py = LEDGE_Y - 80 - tap.apex - CONFIG.heroHeight / 2;
      b.prize(px, py);
      b.goal({ x: px, y: py, kind: "chord" });
    }
  },
};

// Chunk options every chunk takes (see buildFromChunks).
// practice: its critters, ghosts and bars are practice pieces (soft: a
// touch only puffs them).
function soften(objects, from) {
  for (let i = from; i < objects.length; i++) {
    const o = objects[i];
    if (o.type === "critter" || o.type === "ghost" || o.type === "bar") o.soft = true;
  }
}

// shallow: every stretch of water between its ledges (from x0, where the
// ledge before it ends) gets shallows: a sand bar under the water line, so
// a miss wades instead of falling in.
function shallowWater(b, from, x0) {
  const docks = b.objects.slice(from).filter((o) => o.type === "dock").sort((p, q) => p.x - q.x);
  let x = x0;
  for (const d of docks) {
    if (d.x > x + 1) b.add({ type: "shallows", x: Math.round(x), w: Math.round(d.x - x), y: CONFIG.waterY });
    x = Math.max(x, d.x + d.w);
  }
}

// Chunks that take no room on the course (they do not get a speed of their own).
const NO_ROOM = new Set(["hint"]);

// E17: card shows where he last came down (card.x), and the chunk built
// after it (rec, whose objects start at index `from` and rows at `rows`)
// asks for its first input at rec.firstInputX. If that is less than
// CARD_LEAD after the card, the chunk is moved on (its run-in stretched:
// the ledge before it made longer, with notes along the extra stretch), by
// RUNIN_MAX at most. Returns what the level check needs to know about the
// card.
function runIn(b, card, rec, from, rows, brk) {
  const info = { x: card.x, text: card.text, teach: card.teach ?? null, fixed: !!card.fixed, stretched: 0, lead: null };
  if (rec.firstInputX !== null && !card.fixed) {
    const short = Math.ceil(card.x + rec.v * CARD_LEAD - rec.firstInputX - 1e-9); // whole px, never under CARD_LEAD
    const x0 = rec.x0;
    const dock = short > 0 ? b.objects.findLast((q, k) => k < from && q.type === "dock" && q.x + q.w === x0) : null;
    if (dock) {
      const more = Math.min(short, b.sec(RUNIN_MAX));
      for (let k = from; k < b.objects.length; k++) b.objects[k].x += more;
      for (let k = rows; k < b.rows.length; k++) b.rows[k] = [b.rows[k][0] + more, b.rows[k][1] + more];
      for (let k = 0; k < from; k++) {
        const q = b.objects[k];
        if (q.type === "deco" && q.x > x0 - 40 && q.x <= x0) q.x += more; // keep a perch at the end of the ledge
      }
      dock.w += more;
      // Notes along the extra stretch, half a beat apart.
      const half = b.beats(0.5);
      const count = Math.floor((more - b.sec(0.1)) / half);
      if (count >= 1) b.add({ type: "notes", x: x0 + Math.round((more - (count - 1) * half) / 2), y: LEDGE_Y - 50, w: (count - 1) * half, h: 0, count });
      b.x += more;
      if (b.lastLand !== null) b.lastLand += more;
      if (rec.landing) b.landing += more;
      brk.x += more;
      for (const k of ["x0", "x1", "firstInputX", "lastLandX"]) if (rec[k] !== null) rec[k] += more;
      info.stretched = +(more / rec.v).toFixed(3);
    }
  }
  if (rec.firstInputX !== null) info.lead = +((rec.firstInputX - card.x) / rec.v).toFixed(3);
  return info;
}

// The pit check (E13): a pit is a stretch with neither dock nor sand under
// it. The far side of every pit must be at most SAFE_REACH seconds of
// running past the end of a respawn point (a dock or a shelf, or a crate on
// a stretch marked with b.safe, that is long enough for the whole respawn
// run-in at its run speed: respawnRoom, the rule loadLevel keeps), so a
// fall never costs a long re-run. Returns the pits that are not:
// { x, x1, sec, chunk }.
function pitCheck(objects, safes, chunks) {
  const floor = objects
    .filter((o) => o.type === "dock" || o.type === "shallows")
    .map((o) => [o.x, o.x + o.w])
    .sort((p, q) => p[0] - q[0]);
  // The run speed at x, at least (the speed only blends between chunks').
  const vAt = (x) => (chunks.findLast((q) => q.x0 <= x) ?? chunks[0]).v;
  const marked = (o) => safes.some(([a, z]) => o.x < z && o.x + o.w > a);
  const ledges = objects
    .filter((o) => o.type === "dock" || o.type === "shelf" || (o.type === "crate" && marked(o)))
    .filter((o) => o.w >= respawnRoom(Math.max(vAt(o.x), vAt(o.x + o.w))))
    .map((o) => [o.x, o.x + o.w]);
  const out = [];
  let end = floor.length ? floor[0][1] : 0;
  for (const [a, z] of floor) {
    if (a > end + 8) {
      const [p0, p1] = [end, a];
      let s1 = -Infinity;
      for (const [, e] of ledges) if (e <= p1 && e > s1) s1 = e;
      const c = chunks.findLast((q) => q.x0 <= p1) ?? chunks[0];
      const sec = (p1 - Math.min(s1, p0)) / c.v;
      if (sec > SAFE_REACH) out.push({ x: Math.round(p0), x1: Math.round(p1), sec: +sec.toFixed(2), chunk: c.name, at: chunks.indexOf(c) });
    }
    end = Math.max(end, z);
  }
  return out;
}

/**
 * Expand a chunk list into plain level objects. Every chunk takes the
 * options practice (its hazards are practice pieces), shallow (shallows
 * under its water), pick (the branch the greedy pass takes, see goal) and
 * act (the act of the level it opens, for the level check).
 * opts.bpm and opts.meter are the zone song's tempo and beats in a bar;
 * opts.speed = [start, end] the level's run speed. Chunk i of n gets the
 * speed start + (end - start) x smoothstep(i / (n - 1)) (the landing
 * counts as the last chunk), or less if the chunk is only fair up to a
 * lower speed (MAX_SPEED). opts.strict: throw if the pit check fails.
 * Returns { objects, landingX, breaks, rows, chunks, warnings }:
 * breaks = [{ x, v }]: from x on the course runs at v (level.speedAt blends
 * between them); rows: the rhythmic rows, [x0, x1]; chunks: what was built,
 * one { name, d, act, x0, x1, v, firstInputX, firstInputAt, lastLandX,
 * card } a chunk (card: the card that introduces it, see runIn); warnings:
 * the pits that fail the pit check.
 */
export function buildFromChunks(list, rng, theme, opts = {}) {
  const b = new Builder(rng, theme, opts.bpm ?? 120, opts.meter ?? 4);
  const [v0, v1] = opts.speed ?? CONFIG.zoneSpeed.river;
  const hasLanding = list.some(([name]) => name === "landing");
  const n = list.filter(([name]) => !NO_ROOM.has(name)).length + (hasLanding ? 0 : 1);
  const breaks = [];
  const chunks = [];
  let card = null; // a card waiting for the chunk it introduces
  let i = 0;
  const build = (name, d, o) => {
    const fn = CHUNKS[name];
    if (!fn) throw new Error(`Unknown chunk "${name}"`);
    if (NO_ROOM.has(name)) {
      card = fn(b, d, o) ?? card;
      return;
    }
    b.v = Math.min(n > 1 ? v0 + (v1 - v0) * smoothstep(i / (n - 1)) : v0, MAX_SPEED[name] ?? Infinity);
    const brk = { x: b.x, v: b.v };
    breaks.push(brk);
    b.lastLand = null;
    b.firstInput = null;
    i++;
    const from = b.objects.length;
    const rows = b.rows.length;
    const landing = b.landing;
    const x0 = b.x;
    b.chunk = i;
    b.pick = o.pick;
    fn(b, d, o);
    const rec = { name, d, act: o.act ?? null, x0, x1: b.x, v: b.v, firstInputX: b.firstInput, firstInputAt: null, lastLandX: b.lastLand, card: null };
    if (b.landing !== landing) rec.landing = true;
    if (card) rec.card = runIn(b, card, rec, from, rows, brk);
    card = null;
    if (rec.firstInputX !== null) rec.firstInputAt = +((rec.firstInputX - rec.x0) / rec.v).toFixed(3);
    delete rec.landing;
    if (o.practice) soften(b.objects, from);
    if (o.shallow) shallowWater(b, from, rec.x0);
    chunks.push(rec);
  };
  for (const [name, d = 0.5, o = {}] of list) build(name, d, o);
  if (!b.landing) build("landing", 0.5, {});
  swings.clear(); // the swing simulations are only needed while building
  const warnings = pitCheck(b.objects, b.safes, chunks);
  if (opts.strict && warnings.length) {
    throw new Error(`pit check: ${warnings.map((w) => `${w.chunk} at ${w.x}: ${w.sec} s from a safe ledge`).join("; ")}`);
  }
  return { objects: b.objects, landingX: b.landing, breaks, rows: b.rows, chunks, warnings };
}
