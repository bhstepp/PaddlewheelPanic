// Planning bot: plays a level by simulating the real game ahead on copies of
// it, so it keeps working when speeds, physics or mechanics change. Used by
// tools/level-check.html to prove every level can be won and to measure how
// forgiving each required input is (serve from the repo root).
//
// How it plays. The bot keeps a plan: a short list of timed inputs. A copy of
// the game (the "frontier") plays that plan a little way ahead of the real
// one. When the frontier runs into a bad outcome (a fall, a hit, standing
// against a wall...), the bot tries every action a player has at a range of
// times before it, keeps the ones that leave a clean way on, and commits the
// one with the widest timing window (more notes break ties). It knows no
// mechanic by name: gaps, barrels, hooks, lifts and the rest are all just
// "what happens in the simulation if I press now?".
//
// The bot only ever uses what a player has: game.press(), the held flag of
// game.step(dt, held), game.whistle() and, once the game has it, game.down().
//
// Where to plug things in:
//   a new move          one entry in actionList() and one line in ACT
//   a new bad outcome   a counter on the game, named in BAD_COUNTERS
//   something new that reacts to a whistle   whistleCanMatter()
// Everything else (speeds, gravity, new platforms and hazards) needs nothing
// here: the bot finds out by simulating. tools/bot-selftest.html checks the
// two things that rests on (same inputs, same run; copies behave like the
// original), so run it after adding state to the game.
import { Game } from "../www/src/game.js";
import { CONFIG } from "../www/src/config.js";
import { levelDef } from "../www/src/levels/index.js";
import { ZONES } from "../www/src/zones/index.js";
import { rng } from "../www/src/art/ink.js";
import { cloneGame } from "./clone.js";

const DT = CONFIG.step;
const steps = (sec) => Math.round(sec / DT);
const ms = (n) => Math.round(n * DT * 1000);

// Every knob of the planner. Times are in seconds unless noted.
export const DEFAULTS = {
  horizon: 1.6,       // how far ahead of the hero the plan is kept verified
  check: 0.8,         // a candidate input must stay clean until this long after the failure it gets past
  tail: 0.8,          // ...and, if it needs a follow-up input, this long after the failure that one gets past
  settle: 4,          // a rollout runs on while the hero is still in the air or on a hook, up to this much longer
  depth: 3,           // inputs the planner may chain to show a candidate leads somewhere
  lookback: 1.2,      // candidate inputs are tried from a failure back this far (further if nothing works)
  stride: 8,          // physics steps between candidate times (8 = 67 ms)
  holds: [0, 0.33, 0.67, 1], // press lengths tried, as fractions of the longest useful hold
  tap: 0.05,          // the shortest press a player can make
  repress: 0.05,      // pressing again while holding: the input is up for this long first
  picks: 3,           // candidates measured in full when the first is not comfortable (three times as many while the best is tight)
  room: 3,            // a follow-up input should work at this many candidate times in a row
  comfort: 0.3,       // timing windows at least this wide count as equally good
  payoff: 0.8,        // ...and are then told apart by the notes in hand this long after the failure
  blockMax: 0.15,     // pushing against a wall for longer than this is a bad outcome
  letGo: 0.05,        // a long hold is let go this long after landing
  windows: true,      // measure the timing window of every input (and centre the input in it)
  windowCap: 0.25,    // ...scanning this far either way, down to one physics step (8 ms)
  tight: 0.13,        // windows narrower than this are counted as tight
  noise: 0,           // human-like sloppiness: every input lands up to this many ms early or late
  seed: 1,            // seed for that sloppiness
  retakes: 6,         // inputs that may be taken back at a time when a later failure has no way past
  budget: 150000,     // simulated steps one search may spend before it stops being thorough
  maxTime: 240,       // give up after this much game time
};

// ---------------------------------------------------------------- inputs

// Everything a player can do, as data. The planner tries each entry at each
// candidate time. A new move is one entry here and one line in ACT.
//   when   (optional) says when an entry can possibly matter, to save trials.
//   world  marks an input that changes things other than the hero (so two
//          runs with the hero in the same state may still differ).
function actionList(o) {
  const full = Math.ceil(CONFIG.jumpHoldMax / DT) + 1;
  const tap = Math.max(1, steps(o.tap));
  const list = [];
  for (const f of o.holds) {
    const hold = Math.max(tap, Math.round(f * full));
    if (!list.some((a) => a.hold === hold)) list.push({ name: hold === tap ? "tap" : `hold:${ms(hold)}`, type: "press", hold });
  }
  list.push(
    // Press and keep holding: grabs hooks, glides, rides a bounce higher.
    { name: "hold", type: "press", hold: Infinity },
    { name: "release", type: "release", when: (s) => s.held },
    { name: "whistle", type: "whistle", world: true, when: whistleCanMatter },
    { name: "down", type: "down", when: (s) => typeof s.g.down === "function" },
  );
  return list;
}

// How each input reaches the game: the same calls the real input code makes.
const ACT = {
  press(s, a) {
    if (s.held) {
      // The input is down: it has to come up before it can be pressed again.
      s.held = false;
      s.again = s.n + s.o.repress;
      s.againA = a;
      return;
    }
    s.again = 0;
    s.g.press();
    s.held = true;
    s.holdEnd = s.n + a.hold;
    s.landed = 0;
  },
  release(s) {
    s.held = false;
    s.again = 0;
  },
  whistle(s) {
    s.g.whistle();
  },
  down(s) {
    s.g.down();
    s.held = false; // a flick down ends a hold
    s.again = 0;
  },
};

// A whistle (or a drum BOOM) can only matter while something that reacts to
// one is in range. Only a short-cut: a pointless whistle would fail its trial.
function whistleCanMatter(s) {
  const g = s.g;
  const h = g.hero;
  if (h.state !== "run") return false;
  if (h.power && h.power.kind === "drum") return true;
  if (h.whistleCD > 0) return false;
  const lo = h.x - (CONFIG.whistleRangeBehind ?? 0) - 60;
  const hi = h.x + (CONFIG.whistleRangeAhead ?? 0) + 180;
  for (const c of g.level.critters) if (!(c.stun > 0) && c.x > lo && c.x < hi) return true;
  return leverInRange(s);
}

// Inputs worth making although nothing forces them: tried whenever `when`
// holds, and kept if the Captain meter ends up lower with no harm done.
const OPTIONAL = [{ action: "whistle", when: leverInRange }];

function leverInRange(s) {
  const g = s.g;
  const h = g.hero;
  const list = g.level.switches;
  if (!list || !list.length || h.state !== "run" || h.whistleCD > 0) return false;
  const lo = h.x - (CONFIG.whistleRangeBehind ?? 0) - 60;
  const hi = h.x + (CONFIG.whistleRangeAhead ?? 0) + 180;
  for (const sw of list) if (!sw.used && sw.x > lo && sw.x < hi) return true;
  return false;
}

// ---------------------------------------------------------------- bad outcomes

// Counters on the game that mean something went wrong whenever they go up.
// Ones the game does not have (yet) are skipped.
const BAD_COUNTERS = ["falls", "hits", "bonks"];
const BAD_NAMES = ["fall", "hit", "bonk"];
const BLOCKED = 1 << 8; // pushed against a wall for too long
const SAVED = 1 << 9;   // put back on the last safe ledge without a fall being counted
const CAUGHT = 1 << 10; // the Captain meter filled up
const FATAL = 1 | SAVED | CAUGHT;
const RESPAWN_JUMP = 60; // px the hero never moves back in one step unless he was put back

function badName(bad) {
  for (let i = 0; i < BAD_NAMES.length; i++) if (bad & (1 << i)) return BAD_NAMES[i];
  if (bad & CAUGHT) return "caught";
  if (bad & SAVED) return "saved";
  return bad & BLOCKED ? "stuck" : "bad";
}

// ---------------------------------------------------------------- simulation

// Physics steps simulated so far (real game and copies): the planner's unit
// of effort.
let work = 0;

const NONE = Object.freeze([]);

// A game being stepped (the real one or a copy), with the input state and
// the bad-outcome watch that go with it.
class Sim {
  constructor(g, from = null) {
    this.g = g;
    if (from) {
      this.n = from.n;
      this.plan = from.plan;
      this.pi = from.pi;
      this.held = from.held;
      this.holdEnd = from.holdEnd;
      this.again = from.again;
      this.againA = from.againA;
      this.landed = from.landed;
      this.stuck = from.stuck;
      this.splash = from.splash;
      this.over = from.over;
      this.keys = from.keys;
      this.counts = from.counts.slice();
      this.limit = from.limit;
      this.mute = from.mute;
      this.o = from.o;
    } else {
      this.n = 0;          // steps taken; the music clock is n * DT
      this.plan = NONE;    // timed inputs, in time order
      this.pi = 0;         // next entry of the plan
      this.held = false;   // is the jump input held
      this.holdEnd = 0;    // step at which the current hold ends by itself
      this.again = 0;      // step at which a press made during a hold lands (0: none)
      this.againA = null;
      this.landed = 0;     // steps on the ground during a long hold
      this.stuck = 0;      // steps in a row pushed against a wall
      this.splash = false;
      this.over = false;   // the run has ended (won or caught)
      this.keys = BAD_COUNTERS.filter((k) => typeof g[k] === "number");
      this.counts = this.keys.map((k) => g[k]);
      this.limit = Infinity; // hero x beyond which a culled copy has run out of level
      this.mute = 0;         // bad outcomes up to this step are already accepted
      this.o = null;         // { stuckMax, letGo, repress } in steps
    }
    this.bad = 0;          // what went wrong on the last step, if anything
    this.bx = 0;           // ...and where the hero was when it did
  }

  fork() {
    return new Sim(cloneGame(this.g), this);
  }
}

// One physics step: inputs due now, the game's own step, then a look at
// what happened.
function tick(s) {
  const g = s.g;
  const n = ++s.n;
  const x0 = g.hero.x;
  g.setMusicTime(n * DT);
  if (s.again !== 0 && n >= s.again) {
    s.again = 0;
    ACT.press(s, s.againA);
  }
  const plan = s.plan;
  while (s.pi < plan.length && plan[s.pi].t <= n) {
    const e = plan[s.pi++];
    if (e.t === n) ACT[e.a.type](s, e.a);
  }
  if (s.held && n >= s.holdEnd) s.held = false;
  g.step(DT, s.held);
  work++;

  const h = g.hero;
  let bad = 0;
  const keys = s.keys;
  const counts = s.counts;
  for (let i = 0; i < keys.length; i++) {
    const v = g[keys[i]];
    if (v !== counts[i]) {
      if (v > counts[i]) bad |= 1 << BAD_COUNTERS.indexOf(keys[i]);
      counts[i] = v;
    }
  }
  if (h.blocked === true && !h.swing && h.state === "run") {
    if (++s.stuck === s.o.stuckMax + 1) bad |= BLOCKED;
  } else s.stuck = 0;
  if (h.x < x0 - RESPAWN_JUMP && !s.splash) bad |= SAVED;
  s.splash = h.state === "splash";
  if (!s.over && g.state !== "play") {
    s.over = true;
    if (g.state === "caught") bad |= CAUGHT;
  }
  // A player lets go of a long hold soon after landing.
  if (s.held && s.holdEnd === Infinity) {
    if (h.ground) {
      if (++s.landed > s.o.letGo) s.held = false;
    } else s.landed = 0;
  }
  s.bad = bad;
  if (bad !== 0) s.bx = x0;
}

// Has the hero finished whatever he was in the middle of?
function settled(s) {
  const h = s.g.hero;
  return !!h.ground && !h.swing && h.state === "run";
}

// Do two things hold the same values (objects compared field by field, a few
// levels down)? Things in different copies of a game are the same thing when
// they do.
function alike(a, b, depth) {
  let n = 0;
  for (const k in a) {
    n++;
    const u = a[k];
    const v = b[k];
    if (u === v) continue;
    if (typeof u !== "object" || typeof v !== "object" || u === null || v === null) return false;
    if (depth > 0 && !alike(u, v, depth - 1)) return false;
  }
  for (const k in b) n--;
  return n === 0;
}

// Are two simulations at the same step in exactly the same place? Then they
// have the same future. Only the hero and the input state are compared, so
// this is for runs that can only differ through what the hero did.
function sameState(a, b) {
  if (a.held !== b.held || a.again !== b.again || a.stuck !== b.stuck) return false;
  if (a.held && (a.holdEnd !== b.holdEnd || a.landed !== b.landed)) return false;
  const p = a.g;
  const q = b.g;
  if (p.meter !== q.meter || p.notes !== q.notes || p.state !== q.state) return false;
  return alike(p.hero, q.hero, 2);
}

const OK = 0;
const BAD = 1;
const OVER = 2;
const EDGE = 3;
const SAME = 4;

// Play s on until step `end`, and then on until the hero is settled. If he
// still is not at step `cap` that counts as bad: he is not getting anywhere.
// (No cap: stop at `end` whatever he is doing.) Stops early on a bad step,
// at the end of the run, or where a culled copy runs out of level. With
// `ref` (a Prefix), also stops as soon as s is back in the very state the
// reference run was in at that step.
function roll(s, end, cap, ref = null, from = 0) {
  for (;;) {
    if (s.over) return OVER;
    if (s.n >= end) {
      if (cap <= end || settled(s)) return OK;
      if (s.n >= cap) {
        s.bx = s.g.hero.x;
        return BAD;
      }
    }
    tick(s);
    if (s.bad && s.n > s.mute) return BAD;
    if (s.g.hero.x > s.limit) return EDGE;
    if (ref !== null && s.n >= from && s.n <= ref.to && (s.n - ref.n0) % ref.every === 0) {
      if (sameState(s, ref.snaps[(s.n - ref.n0) / ref.every])) return SAME;
    }
  }
}

// A plan replayed from a state up to a step, with snapshots along the way so
// any step in between can be branched from cheaply.
class Prefix {
  constructor(from, plan, to, every) {
    this.n0 = from.n;
    this.every = every;
    this.snaps = [from]; // `from` is never stepped
    this.to = from.n;    // last step reached cleanly
    this.meter = [from.g.meter];
    const p = from.fork();
    p.plan = plan;
    p.pi = 0;
    while (p.n < to) {
      tick(p);
      if ((p.bad && p.n > p.mute) || p.over || p.g.hero.x > p.limit) break;
      this.to = p.n;
      this.meter.push(p.g.meter);
      if ((p.n - this.n0) % every === 0) this.snaps.push(p.n < to ? p.fork() : p);
    }
  }

  // The latest step on the snapshot lattice that is not after n.
  floor(n) {
    return this.n0 + Math.floor((Math.min(n, this.to) - this.n0) / this.every) * this.every;
  }

  // The last snapshot step at which the hero was running on the ground (the
  // first step if he never was): where the manoeuvre the replay ends in began.
  calm() {
    for (let i = this.snaps.length - 1; i > 0; i--) if (settled(this.snaps[i])) return this.n0 + i * this.every;
    return this.n0;
  }

  // The state after step n, to read or fork but never to step (null if n is
  // not on the snapshot lattice or the replay did not get there).
  peek(n) {
    if (n < this.n0 || n > this.to || (n - this.n0) % this.every) return null;
    return this.snaps[(n - this.n0) / this.every];
  }

  // A fresh copy of the state after step n (null if the replay did not get there).
  at(n) {
    if (n < this.n0 || n > this.to) return null;
    const s = this.snaps[Math.floor((n - this.n0) / this.every)].fork();
    while (s.n < n) tick(s);
    return s;
  }
}

// Notes and style count as "more notes" when candidates are otherwise equal.
function reward(g) {
  return g.notes + (g.bonus ?? 0) + (g.stomps ?? 0) + (g.reel ? 10 : 0);
}

const FAIL = 0;
const MAYBE = 1; // gets past the failure but runs into another one further on
const CLEAN = 2;
// A failure counts as a new one, further on, only if it happens more than a
// hero's width past the old one and, unless it is clearly further, later by
// the time it takes to run that far. (Not later alone: hanging about before
// failing is not getting anywhere. Not further alone: where he drops through
// a floor that vanishes on the beat says little.)
const PAST = CONFIG.heroHalfWidth * 2;

const FIXED = 1;
const NOFIX = 0;
const STALE = -1;
const RETRY = 2;

// ---------------------------------------------------------------- planner

class Planner {
  constructor(game, o) {
    this.o = o;
    this.actions = actionList(o);
    this.H = steps(o.horizon);
    this.CHECK = steps(o.check);
    this.TAIL = steps(o.tail);
    this.SETTLE = steps(o.settle);
    this.LOOKBACK = steps(o.lookback);
    this.STRIDE = Math.max(1, o.stride | 0);
    this.COMFORT = steps(o.comfort);
    this.PAYOFF = steps(o.payoff);
    this.CAP = steps(o.windowCap);
    this.TIGHT = steps(o.tight);
    this.GRACE = steps(0.25);
    // How far past the hero a culled copy must reach: his travel over the
    // longest look-ahead, plus the range of anything that acts at a distance.
    this.REACH = Math.max(CONFIG.whistleRangeAhead ?? 0, CONFIG.drumRadius ?? 0) + 250;
    this.SPAN = o.horizon + o.check + 1;

    this.real = new Sim(game);
    this.real.o = { stuckMax: steps(o.blockMax), letGo: steps(o.letGo), repress: Math.max(1, steps(o.repress)) };
    this.plan = NONE;      // inputs still to come
    this.front = null;     // the plan played ahead of the real game
    this.accepted = 0;     // bad outcomes up to this step could not be avoided
    this.locked = 0;       // inputs up to this step can no longer be taken back (noise mode)
    this.vmax = 0;         // fastest the hero has been moving lately, px/s
    this.inputs = [];      // every input made: { t, x, action, kind, early, late, ... }
    this.log = [];
    this.trace = o.trace ? [] : null;
    this.picked = [];
    this.stats = { searches: 0, trials: 0, unfixed: 0, desync: 0, retakes: 0 };
    this.bans = [];        // inputs taken back: { a, lo, hi } (action, steps) not to be picked again
    this.need = 1;         // candidate times in a row a follow-up input must work at
    this.holding = null;   // the press whose hold is still going, to name its kind
    this.optAt = 0;        // next step at which optional inputs are considered
    this.spentFrom = 0;
    this.noise = o.noise > 0 ? rng(o.seed) : null;
    // What the frontier predicted, to check the real game against.
    this.tx = new Float64Array(1024);
    this.ty = new Float64Array(1024);
    this.tn = new Int32Array(1024).fill(-1);
    this.derive();
  }

  // A cut-down copy of the real game as it is now, good for a few seconds
  // (and at least until the hero is well past x = `past`).
  view(past = 0) {
    const R = this.real;
    const h = R.g.hero;
    const speed = Math.max(h.speed || 0, this.vmax, 200);
    const x1 = Math.max(h.x + speed * 1.3 * this.SPAN, past + speed * 1.3 * (this.o.check + 1)) + this.REACH;
    const x0 = Math.min(h.x - this.REACH, (h.lastSafe ? h.lastSafe.x : h.x) - 100);
    const s = new Sim(cloneGame(R.g, { x0, x1 }), R);
    s.limit = x1 - this.REACH;
    s.mute = this.accepted;
    return s;
  }

  // Restart the frontier from the real game.
  derive() {
    const F = this.view();
    F.plan = this.plan;
    F.pi = 0;
    this.front = F;
    this.tn.fill(-1);
  }

  setPlan(plan) {
    this.plan = plan;
    this.real.plan = plan;
    this.real.pi = 0;
    this.derive();
  }

  get time() {
    return this.real.n * DT;
  }

  // ---- one real step

  step() {
    const R = this.real;
    if (!R.over) {
      this.look();
      this.seize();
    }
    const n = R.n + 1;
    for (let i = R.pi; i < R.plan.length && R.plan[i].t <= n; i++) if (R.plan[i].t === n) this.made(R.plan[i]);
    const x0 = R.g.hero.x;
    tick(R);
    const h = R.g.hero;
    if (h.x > x0) this.vmax = Math.max(this.vmax * 0.995, (h.x - x0) / DT);
    if (R.bad) this.log.push(`${badName(R.bad)}@${Math.round(x0)}`);
    // Did the real game do what the frontier said it would?
    const slot = n & 1023;
    if (this.tn[slot] === n && (this.tx[slot] !== h.x || this.ty[slot] !== h.y)) {
      this.stats.desync++;
      if (this.stats.desync <= 3) this.log.push(`desync@${Math.round(h.x)}`);
      this.derive();
    }
    const hold = this.holding;
    if (hold) {
      if (h.swing) hold.swung = true;
      if (h.gliding) hold.glided = true;
      if (!R.held && !R.again) this.nameHold(n);
    }
    if (this.plan.length && this.plan[0].t <= n) this.plan = this.real.plan = this.plan.filter((e) => e.t > n);
    this.real.pi = 0;
  }

  // An input is being made on the real game right now.
  made(e) {
    const R = this.real;
    const h = R.g.hero;
    const a = e.a;
    if (this.holding && a.type === "press") this.nameHold(R.n + 1);
    const rec = { t: +((R.n + 1) * DT).toFixed(2), x: Math.round(h.x), action: a.name, kind: a.type, ...e.win };
    if (e.optional) rec.optional = true;
    if (e.forced) rec.forced = true;
    if (a.type === "down") rec.kind = h.ground ? "slide" : "dive";
    this.inputs.push(rec);
    if (a.type === "press") this.holding = { rec, start: R.n + 1, swung: false, glided: false };
  }

  // A press is named by what its hold turned out to do.
  nameHold(n) {
    const hold = this.holding;
    this.holding = null;
    const len = (n - hold.start) * DT;
    hold.rec.kind = hold.swung ? "hook" : hold.glided ? "glide" : len < 0.07 ? "tap" : "hold";
  }

  // ---- keeping the plan verified ahead

  look() {
    const R = this.real;
    let fresh = false;
    for (let guard = 0; guard < 24; guard++) {
      const F = this.front;
      const end = R.n + this.H;
      const cap = end + this.SETTLE;
      let r = OK;
      for (;;) {
        if (F.over) {
          r = OVER;
          break;
        }
        if (F.n >= end && (F.n >= cap || settled(F))) break;
        tick(F);
        const slot = F.n & 1023;
        this.tn[slot] = F.n;
        this.tx[slot] = F.g.hero.x;
        this.ty[slot] = F.g.hero.y;
        if (F.bad && F.n > this.accepted) {
          r = BAD;
          break;
        }
        if (F.g.hero.x > F.limit) {
          r = EDGE;
          break;
        }
      }
      if (r === OK || r === OVER) return;
      if (r === EDGE) {
        // The frontier has run out of its cut-down level: start it again from here.
        if (fresh) return;
        fresh = true;
        this.derive();
        continue;
      }
      const tf = F.n;
      const what = `${badName(F.bad)}@${Math.round(F.bx)}`;
      const res = this.fix(tf, F.bx, what);
      if (res === STALE) {
        // A fresh replay does not get as far as the frontier did: go by the replay.
        this.stats.desync++;
        this.derive();
      } else if (res === RETRY) {
        // An input was taken back: the frontier starts again without it.
      } else if (res === NOFIX) {
        this.stats.unfixed++;
        this.log.push(`nofix:${what}`);
        this.accepted = Math.max(this.accepted, tf);
      }
    }
  }

  // ---- searching for a fix

  // The plan runs into something bad at step tf, with the hero at xf. Find
  // the input that gets past it with the most room for error, and put it in
  // the plan.
  fix(tf, xf, what) {
    const R = this.real;
    const st = this.stats;
    st.searches++;
    this.spentFrom = work;
    const first = Math.max(R.n + 1, this.locked + 1);
    if (first > tf) return NOFIX;
    if (this.bans.length) this.bans = this.bans.filter((b) => b.hi >= first);
    const pre = new Prefix(this.view(xf), this.plan, tf - 1, this.STRIDE);
    if (pre.to < tf - 1) return STALE;

    // A trial drops the inputs of the plan that come after it, so it is only
    // compared with the plan as it stands from the last of those on.
    const lastEv = this.plan.length ? this.plan[this.plan.length - 1].t : 0;

    // Candidate times sit on the snapshot lattice, latest first.
    const top = pre.floor(tf - 1) + 1;
    const cells = [];        // { a, t, st, reward, x, xb, ok, chain }: see trial() and choose()
    const byKey = new Map(); // a * 1e7 + t -> cell
    let from = top;
    const sweep = (lo) => {
      for (let t = from; t >= lo; t -= this.STRIDE) {
        const base = pre.peek(t - 1);
        for (let a = 0; a < this.actions.length; a++) {
          const act = this.actions[a];
          if (act.when && !act.when(base)) continue;
          const c = this.trial(pre, t, a, tf, xf, Math.max(t + 1, lastEv));
          cells.push(c);
          byKey.set(a * 1e7 + t, c);
        }
        from = t - this.STRIDE;
        if (this.spent() > this.o.budget) break;
      }
    };
    // Look back over the whole manoeuvre that ends in the failure.
    sweep(Math.max(first, Math.min(tf - this.LOOKBACK, pre.calm() - (this.LOOKBACK >> 1))));
    let best = this.choose(pre, cells, byKey, tf, xf);
    if (!best && from >= first && this.spent() <= this.o.budget) {
      // Nothing close to the failure works: look all the way back to now.
      sweep(first);
      best = this.choose(pre, cells, byKey, tf, xf);
    }
    if (this.trace) {
      const picked = this.picked.splice(0);
      const n = [0, 0, 0];
      for (const c of cells) n[c.st]++;
      const w = best && best.win;
      const b = best ? `${best.act.name} in ${((best.t - R.n) * DT).toFixed(2)}s -${w ? ms(w.early) : "?"}+${w ? ms(w.late) : "?"}${w && w.open ? " open" : ""}` : "NONE";
      this.trace.push(`t=${this.time.toFixed(2)} x=${Math.round(R.g.hero.x)} ${what} in ${((tf - R.n) * DT).toFixed(2)}s: clean ${n[CLEAN]} maybe ${n[MAYBE]} fail ${n[FAIL]} -> ${b} (${this.spent()} steps)`, ...picked);
    }
    if (best) {
      this.commit(best.t, best.act, best.win);
      return FIXED;
    }
    if (this.trace && this.o.trace > 3) {
      this.trace.push(`    plan ${this.plan.map((e) => `${e.a.name}@${((e.t - R.n) * DT).toFixed(3)}`).join(",")}`);
      for (let a = 0; a < this.actions.length; a++) this.trace.push(`    ${this.actions[a].name}: ${cells.filter((c) => c.a === a).map((c) => `${((c.t - R.n) * DT).toFixed(3)}/${c.st}/${Math.round(c.xb)}`).join(" ")}`);
    }
    if (this.takeBack(first)) return RETRY;
    return this.leastBad(pre, cells, tf) ? FIXED : NOFIX;
  }

  // Make action a at step t on a copy of the replay (as it was just before)
  // and see how far it gets.
  trial(pre, t, a, tf, xf, cmpFrom) {
    this.stats.trials++;
    const act = this.actions[a];
    const s = pre.peek(t - 1).fork();
    s.plan = [{ t, a: act }];
    s.pi = 0;
    // Every candidate of a search is played to the same moment, and its
    // reward read at the same moment.
    const sample = tf + this.PAYOFF;
    const end = tf + this.CHECK;
    const ref = act.world ? null : pre;
    let r = roll(s, sample, 0, ref, cmpFrom);
    const got = reward(s.g);
    const x = s.g.hero.x;
    if (r === OK) r = roll(s, end, end + this.SETTLE, ref, cmpFrom);
    if (r === SAME) return { a, t, st: FAIL, reward: got, x: 0, xb: xf, ok: undefined };
    if (r !== BAD) return { a, t, st: CLEAN, reward: got, x, xb: Infinity, ok: undefined };
    return { a, t, st: this.past(s, xf, tf) ? MAYBE : FAIL, reward: got, x: 0, xb: s.bx, ok: undefined };
  }

  // Group the trials into runs of neighbouring times at which the same
  // action goes the same way, try the most promising ones for real, and
  // return the best.
  choose(pre, cells, byKey, tf, xf) {
    const o = this.o;
    const S = this.STRIDE;
    const far = this.far(this.real);
    const live = (c) => c !== undefined && c.st !== FAIL && c.ok !== false && !(this.bans.length && this.banned(this.actions[c.a], c.t));
    // Trials go the same way if both stay clean or fail at about the same place.
    const akin = (c, d) => live(d) && (c.xb === d.xb || Math.abs(c.xb - d.xb) <= far);
    const picks = [];
    const used = new Set();
    for (const c of cells) {
      if (!live(c) || used.has(c)) continue;
      // Walk to both ends of the run this trial belongs to.
      const run = [c];
      for (let t = c.t + S, p = c, d; akin(p, (d = byKey.get(c.a * 1e7 + t))); t += S, p = d) run.push(d);
      for (let t = c.t - S, p = c, d; akin(p, (d = byKey.get(c.a * 1e7 + t))); t -= S, p = d) run.unshift(d);
      for (const d of run) used.add(d);
      const mid = run[run.length >> 1];
      // rank: 2 stays clean, 1 fails clearly further on, 0 only a little further on.
      picks.push({ cell: mid, width: run.length * S, rank: mid.st === CLEAN ? 2 : mid.xb - xf >= far ? 1 : 0 });
    }
    // Runs that get clearly past the failure come first, the widest (up to
    // comfortable) before the rest, and clean ones before ones that need a
    // follow-up when they are as wide.
    const cap = (w) => Math.min(w, this.COMFORT);
    const tier = (p) => (p.rank > 0 ? 1 : 0);
    picks.sort((p, q) => tier(q) - tier(p) || cap(q.width) - cap(p.width) || q.rank - p.rank || q.cell.reward - p.cell.reward || q.cell.x - p.cell.x || q.width - p.width || p.cell.a - q.cell.a || p.cell.t - q.cell.t);

    if (this.trace && o.trace > 2) this.picked.push(`    (${picks.length} runs: ${picks.slice(0, 14).map((p) => `${this.actions[p.cell.a].name}@${((p.cell.t - this.real.n) * DT).toFixed(2)}/w${ms(p.width)}/r${p.rank}/n${p.cell.reward}`).join(" ")})`);
    let best = null;
    let tried = 0;
    const consider = (cell) => {
      const act = this.actions[cell.a];
      const ev = { t: cell.t, a: act };
      let chain = NONE;
      if (cell.st !== CLEAN) {
        if (cell.ok === undefined) {
          cell.chain = this.viable(pre.peek(cell.t - 1), [ev], xf, tf, o.depth, tf + this.CHECK);
          cell.ok = !!cell.chain;
        }
        if (!cell.ok) return false;
        chain = cell.chain ?? NONE;
      }
      tried++;
      const win = o.windows ? this.measure(pre, cell.t, act, chain, tf, xf, (t) => byKey.get(cell.a * 1e7 + t)) : null;
      const t = win ? win.t : cell.t;
      const width = win ? (win.open ? this.CAP : win.early) + win.late : 0;
      const cand = { t, act, win, score: cap(width), reward: cell.reward, x: cell.x };
      if (!best || cand.score > best.score || (cand.score === best.score && (cand.reward > best.reward || (cand.reward === best.reward && cand.x > best.x)))) best = cand;
      return true;
    };
    // First ask that any follow-up input a candidate needs has room for
    // error too; only if nothing passes, take a follow-up that just works.
    // Enough candidates have been measured once one is comfortable; a few
    // will do if the best is not tight, and more are tried while it is.
    const enough = () => best && (!o.windows || best.score >= this.COMFORT || tried >= o.picks * (best.score < this.TIGHT ? 3 : 1));
    for (this.need = Math.max(1, o.room | 0); ; this.need = 1) {
      for (const p of picks) {
        if (enough() || this.spent() > o.budget * 2) break;
        const got = consider(p.cell);
        if (this.trace && o.trace > 1) this.picked.push(`    pick ${this.actions[p.cell.a].name} in ${((p.cell.t - this.real.n) * DT).toFixed(2)}s width ${ms(p.width)} rank ${p.rank} reward ${p.cell.reward} room ${this.need} -> ${got ? `best ${ms(best.score)}` : "not viable"}${p.cell.chain && p.cell.chain.length ? ` then ${p.cell.chain.map((e) => `${e.a.name}@${((e.t - this.real.n) * DT).toFixed(3)}`).join(",")}` : ""}`);
      }
      if (best || this.need === 1) break;
      for (const c of cells) if (c.st === MAYBE) c.ok = undefined;
    }
    if (!best) {
      // No run held up at its middle: try whatever else got past the failure.
      for (const c of cells) {
        if (!live(c) || this.spent() > o.budget * 2) continue;
        if (consider(c)) break;
      }
    }
    return best;
  }

  spent() {
    return work - this.spentFrom;
  }

  // Nothing gets past a failure. The input made for the failure before it
  // may be what leaves no way on: if it is still to come, take it back and
  // rule it out, so that the search for that earlier failure picks another.
  takeBack(first) {
    let e = null;
    for (const p of this.plan) if (p.t >= first && !p.forced) e = p;
    if (!e || this.bans.length >= this.o.retakes) return false;
    this.bans.push({ a: e.a, lo: e.lo ?? e.t, hi: e.hi ?? e.t });
    this.stats.retakes++;
    if (this.trace) this.trace.push(`    took back ${e.a.name} in ${((e.t - this.real.n) * DT).toFixed(2)}s`);
    this.setPlan(this.plan.filter((p) => p.t < e.t));
    return true;
  }

  banned(act, t) {
    for (const b of this.bans) if (b.a === act && t >= b.lo && t <= b.hi) return true;
    return false;
  }

  // How much further on a failure has to be to count as clearly further: a
  // quarter of a second's run.
  far(s) {
    return this.GRACE * DT * Math.max(100, s.g.hero.speed || 0);
  }

  // Did s, which has just gone bad, get past the failure at step tOld, x = xOld?
  past(s, xOld, tOld) {
    const d = s.bx - xOld;
    if (d <= PAST) return false;
    return (s.n - tOld) * DT * Math.max(100, s.g.hero.speed || 0) >= PAST || d >= this.far(s);
  }

  // Play evs from `base` (the state just before evs[0]) to step `end`.
  // Returns the simulation where it went bad, or null if it stays clean.
  fails(base, evs, end) {
    const s = base.fork();
    s.plan = evs;
    s.pi = 0;
    return roll(s, end, end + this.SETTLE) === BAD ? s : null;
  }

  // Is there a clean way on, as far as step `end`, from `base` (the state
  // just before evs[0]) once evs are made? Returns the further inputs that
  // show it (often none), or null. xOld and tOld are where and when the
  // failure this is meant to get past happens; `ref` is the replay that ran
  // into it.
  viable(base, evs, xOld, tOld, depth, end, ref = null) {
    const s = base.fork();
    s.plan = evs;
    s.pi = 0;
    const first = evs[0];
    const last = evs[evs.length - 1].t;
    const r = roll(s, end, end + this.SETTLE, first.a.world ? null : ref, first.t + 1);
    if (r === SAME) return null; // it changed nothing
    if (r !== BAD) return NONE;
    const tb = s.n;
    const xb = s.bx;
    if (!this.past(s, xOld, tOld)) return null; // it did not help
    // Out of depth or patience: trust whatever got clearly further.
    if (depth <= 1 || this.spent() > this.o.budget) return xb - xOld >= this.far(s) ? NONE : null;
    // Another input is needed: the latest one that works, and that still
    // works when made a stride or two earlier (room for error).
    const pre = new Prefix(base, evs, tb - 1, this.STRIDE);
    const S = this.STRIDE;
    const floor = last + 1;
    const lo = Math.max(floor, Math.min(tb - this.LOOKBACK, pre.calm() - (this.LOOKBACK >> 1)));
    const acts = this.actions;
    const memo = new Map();
    const next = Math.max(end, tb + this.TAIL); // the same for every follow-up tried
    const sub = (t, i) => {
      const key = i * 1e7 + t;
      let v = memo.get(key);
      if (v === undefined) {
        const b = pre.peek(t - 1);
        v = b && (!acts[i].when || acts[i].when(b)) ? this.viable(b, [{ t, a: acts[i] }], xb, tb, depth - 1, next, pre) : null;
        memo.set(key, v);
      }
      return v;
    };
    for (let t = pre.floor(tb - 1) + 1; t >= lo; t -= S) {
      for (let i = 0; i < acts.length; i++) {
        if (!sub(t, i)) continue;
        let n = 1;
        while (n < this.need && t - n * S >= floor && sub(t - n * S, i)) n++;
        if (n < this.need) continue;
        const mid = Math.max(floor, t - (n >> 1) * S);
        const at = sub(mid, i) ? mid : t;
        return [{ t: at, a: acts[i] }, ...sub(at, i)];
      }
    }
    return null;
  }

  // How many steps earlier and later the input could be made and still leave
  // a clean way on (each capped), after moving it to the middle of that
  // window. cellAt(t) gives the trial the search already made at t, if any;
  // `ok(base, ev)` replaces the test for optional inputs.
  //
  // Times at which the input needs no follow-up at all are counted first; if
  // they make a comfortable window, that is the answer. Otherwise times that
  // need a follow-up input (one with room for error) count too.
  measure(pre, tc, act, chain, tf, xf, cellAt = null, ok = null) {
    const S = this.STRIDE;
    const HALF = Math.max(1, S >> 1);
    const CAP = this.CAP;
    // The input cannot move to before now, or past the input before it.
    let floor = Math.max(pre.n0 + 1, this.locked + 1);
    let ceil = tf;
    let dropped = Infinity; // the first input of the plan that this one replaces
    for (const e of this.plan) {
      if (e.t < tc) floor = Math.max(floor, e.t + 1);
      else if (ok) ceil = Math.min(ceil, e.t - 1); // an optional input keeps the ones after it
      else dropped = Math.min(dropped, e.t);
    }
    // States from there on must not include the inputs this one replaces.
    let late = null;
    const state = (n) => {
      if (n < dropped) return pre.at(n);
      if (!late) late = new Prefix(pre.at(dropped - 1), NONE, tc + 2 * CAP + S, S);
      return late.at(n);
    };
    const end = tf + this.CHECK;
    // Follow-up inputs that worked for a time already tested: tried first.
    const chains = chain.length ? [chain] : [];
    const follow = (t) => {
      const base = state(t - 1);
      const ev = { t, a: act };
      for (const ch of chains) {
        const rest = ch.filter((c) => c.t > t);
        // (Only if the first of them still has its room for error after this one.)
        if (rest.length && rest[0].t - t > (this.need - 1) * S && !this.fails(base, [ev, ...rest], Math.max(end, rest[rest.length - 1].t + this.CHECK))) return true;
      }
      const found = this.viable(base, [ev], xf, tf, this.o.depth, end);
      if (found && found.length) {
        chains.unshift(found);
        if (chains.length > 3) chains.pop();
      }
      return !!found;
    };
    // How the input does at step t: 2 clean, 1 fine with a follow-up input,
    // 0 no good, -1 not clean and not yet looked into.
    const memo = new Map();
    const grade = (t, deep) => {
      let v = memo.get(t);
      if (v === undefined) {
        v = 0;
        if (t >= floor && t <= ceil && !(this.bans.length && this.banned(act, t))) {
          // A trial of the search may already say how this time goes.
          const cell = cellAt && t <= dropped ? cellAt(t) : undefined;
          if (cell !== undefined && cell.st !== MAYBE) v = cell.st === CLEAN ? 2 : 0;
          else if (cell !== undefined && cell.ok !== undefined) v = cell.ok ? 1 : 0;
          else if (cell !== undefined) v = -1;
          else {
            const base = state(t - 1);
            if (base && (!act.when || act.when(base))) {
              if (ok) v = ok(base, { t, a: act }) ? 2 : 0;
              else {
                const s = this.fails(base, [{ t, a: act }], end);
                v = !s ? 2 : this.past(s, xf, tf) ? -1 : 0;
              }
            }
          }
        }
        memo.set(t, v);
      }
      if (v === -1 && deep) {
        v = follow(t) ? 1 : 0;
        memo.set(t, v);
        const cell = cellAt && t <= dropped ? cellAt(t) : undefined;
        if (cell !== undefined) cell.ok = v === 1;
      }
      return v;
    };
    const scan = (deep) => {
      const good = (t) => grade(t, deep) >= (deep ? 1 : 2);
      // How far from `from` the input stays good in one direction: in half
      // strides first, then halving the last one to find the edge to the step.
      const reach = (from, dir) => {
        let k = 0;
        while (k < CAP) {
          const next = Math.min(CAP, k + HALF);
          if (good(from + dir * next)) {
            k = next;
            continue;
          }
          let hi = next;
          while (hi - k > 1) {
            const mid = (k + hi) >> 1;
            if (good(from + dir * mid)) k = mid;
            else hi = mid;
          }
          break;
        }
        return k;
      };
      let t = tc;
      let early = 0;
      let after = 0;
      for (let pass = 0; pass < 4; pass++) {
        early = reach(t, -1);
        after = reach(t, 1);
        // Move towards the middle of what was found, in whole strides so that
        // tests already made stay useful.
        const shift = Math.trunc((after - early) / 2 / S) * S;
        if (!shift || !good(t + shift)) break;
        t += shift;
      }
      if (early < CAP && after < CAP) {
        // Both edges are known: the middle, to the step.
        const mid = t + ((after - early) >> 1);
        if (mid !== t && good(mid)) {
          early += mid - t;
          after -= mid - t;
          t = mid;
        }
      }
      // Open: it ran into "now" (or the input before) rather than into a failure.
      const open = early < CAP && t - early - 1 < floor;
      return { t, early, late: after, open };
    };
    if (grade(tc, false) === 2) {
      const win = scan(false);
      if ((win.open ? CAP : win.early) + win.late >= this.COMFORT) return win;
    }
    return scan(true);
  }

  // Put an input in the plan. Later inputs are dropped: the frontier will
  // ask for them again if they are still needed.
  commit(t, act, win, extra = null) {
    const now = this.real.n;
    if (this.noise) {
      // A sloppy player: the input lands a little early or late, and cannot be taken back.
      const off = Math.round(((this.noise() * 2 - 1) * this.o.noise) / 1000 / DT);
      t = Math.max(now + 1, this.locked + 1, t + off);
      this.locked = t;
    }
    const ev = { t, a: act, win: win ? { early: ms(win.early), late: ms(win.late), ...(win.open ? { open: true } : null) } : null, ...extra };
    if (win) {
      ev.lo = t - win.early;
      ev.hi = t + win.late;
    }
    const keep = extra && extra.optional ? this.plan.filter((e) => e.t > now) : this.plan.filter((e) => e.t > now && e.t < t);
    keep.push(ev);
    keep.sort((p, q) => p.t - q.t);
    this.setPlan(keep);
  }

  // Nothing gets past the failure cleanly. Take whatever costs least.
  leastBad(pre, cells, tf) {
    const end = tf + steps(1);
    const cost = (base, plan) => {
      const s = base.fork();
      s.plan = plan;
      s.pi = 0;
      let count = 0;
      let firstBad = 0;
      while (s.n < end && !s.over && s.g.hero.x <= s.limit) {
        tick(s);
        if (s.bad) {
          count++;
          if (!firstBad) firstBad = s.n;
          if (s.bad & FATAL) break;
        }
      }
      return { meter: s.g.meter + (s.bad & FATAL ? 50 : 0), count, firstBad };
    };
    let best = { ...cost(pre.snaps[0], this.plan), cell: null };
    const tryCells = cells.filter((c) => c.st === MAYBE);
    for (const c of tryCells.length ? tryCells : cells) {
      if (this.spent() > this.o.budget * 2) break;
      const r = cost(pre.peek(c.t - 1), [{ t: c.t, a: this.actions[c.a] }]);
      if (r.meter < best.meter - 0.5 || (Math.abs(r.meter - best.meter) <= 0.5 && r.firstBad > best.firstBad)) best = { ...r, cell: c };
    }
    if (!best.cell) return false;
    this.stats.unfixed++;
    this.log.push(`forced:${this.actions[best.cell.a].name}`);
    this.accepted = Math.max(this.accepted, best.firstBad);
    this.commit(best.cell.t, this.actions[best.cell.a], { early: 0, late: 0 }, { forced: true });
    return true;
  }

  // ---- optional inputs (levers)

  seize() {
    const R = this.real;
    if (R.n < this.optAt) return;
    for (const opt of OPTIONAL) {
      if (!opt.when(R)) continue;
      const act = this.actions.find((a) => a.name === opt.action);
      if (!act || this.plan.some((e) => e.a === act)) continue;
      this.optAt = R.n + steps(0.1);
      this.spentFrom = work;
      const first = Math.max(R.n + 1, this.locked + 1);
      const pre = new Prefix(this.view(), this.plan, R.n + this.H, this.STRIDE);
      // It pays if the Captain is further back right after it than without
      // it, and the rest of the plan still goes through cleanly.
      const pays = (base, ev) => {
        if (!opt.when(base)) return false;
        const s = base.fork();
        s.plan = [ev, ...this.plan.filter((e) => e.t >= ev.t)];
        s.pi = 0;
        tick(s);
        const without = pre.meter[ev.t - pre.n0];
        if ((s.bad && s.n > s.mute) || without === undefined || !(s.g.meter < without - 1)) return false;
        const end = ev.t + this.CHECK;
        return roll(s, end, end + this.SETTLE) !== BAD;
      };
      // The first stretch of times at which it pays; aim a little way into it.
      let run = 0;
      let start = 0;
      for (let t = pre.n0 + 1; t <= pre.to; t += this.STRIDE) {
        if (t < first) continue;
        if (pays(pre.peek(t - 1), { t, a: act })) {
          if (!run) start = t;
          run++;
        } else if (run) break;
      }
      if (!run) continue;
      const t = start + Math.min(run >> 1, Math.ceil(this.COMFORT / 2 / this.STRIDE)) * this.STRIDE;
      const win = this.o.windows ? this.measure(pre, t, act, NONE, pre.to, 0, null, pays) : null;
      this.commit(win ? win.t : t, act, win, { optional: true });
      this.optAt = 0;
      return;
    }
  }
}

// The planner's parts, for tools/bot-selftest.html and for experiments.
export const lab = { Sim, Prefix, Planner, tick, roll, settled, actionList, steps, DT };

// ---------------------------------------------------------------- entry point

/**
 * Play a level with the planning bot.
 * spec: a level id ("2-1") or a level definition. opts: any of DEFAULTS,
 * plus `zone` (zone id for a daily course), `detail` (include every input in
 * the result) and `trace` (include a line per search; 2 adds the candidates
 * measured, 3 every group of trials, 4 every trial of a search that found
 * nothing).
 *
 * Returns the outcome of the run (won, stars, notes, reel, ft, time, meter,
 * falls, hits, log) and how it had to be played:
 *   inputs, apm    inputs made (letting go is not counted) and inputs a minute
 *   kinds          those inputs by what they turned out to be (tap, hold, hook...)
 *   minWindow      the narrowest timing window among them, in ms: how much
 *                  earlier plus how much later the input could have come
 *                  (each side capped at windowCap), and minWindowAt, its x
 *   tight          how many inputs had a window under `tight`
 *   unfixed        failures the bot found no clean way past (0 on a fair level)
 *   desync         times the real game did not do what the look-ahead said
 *                  (0 unless copies of the game are not faithful)
 *   retakes        inputs taken back because they led nowhere
 * or { error: "timeout", x, log } if the run did not end.
 */
export async function runBot(spec, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const def = typeof spec === "string" ? levelDef(spec) : spec;
  const zone = opts.zone ? ZONES.find((z) => z.id === opts.zone) : undefined;
  let res = null;
  const g = new Game({ sfx() {}, haptic() {}, musicTime() { return 0; }, win(r) { res = r; }, lose(r) { res = r; } });
  g.load(def, zone ? { zone } : {});
  const t0 = performance.now();
  const w0 = work;
  const bot = new Planner(g, o);
  while (!res && bot.time < o.maxTime) bot.step();
  const log = bot.log.join(" ");
  if (!res) return { error: "timeout", x: Math.round(g.hero.x), log, trace: bot.trace };

  // Fairness: the narrowest timing window among the inputs the bot made.
  const inputs = bot.inputs;
  const counted = inputs.filter((i) => i.kind !== "release");
  const cap = ms(steps(o.windowCap));
  let minWindow = null;
  let minWindowAt = null;
  let tight = 0;
  const kinds = {};
  for (const i of inputs) {
    if (i.kind !== "release") kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
    if (i.early === undefined) continue;
    i.window = (i.open ? cap : i.early) + i.late;
    if (minWindow === null || i.window < minWindow) {
      minWindow = i.window;
      minWindowAt = i.x;
    }
    if (i.window < o.tight * 1000) tight++;
  }
  const out = {
    won: res.won,
    stars: res.stars,
    notes: `${res.collected}/${res.totalNotes}+${res.bonus}`,
    reel: res.reel,
    ft: res.distanceFt,
    time: res.timeSec,
    meter: Math.round(g.meter),
    log,
    minWindow,
    minWindowAt,
    tight,
    inputs: counted.length,
    apm: res.timeSec ? Math.round((counted.length / res.timeSec) * 600) / 10 : 0,
    falls: g.falls,
    hits: g.hits,
    kinds,
    unfixed: bot.stats.unfixed,
    desync: bot.stats.desync,
    retakes: bot.stats.retakes,
    searches: bot.stats.searches,
    work: work - w0,
    ms: Math.round(performance.now() - t0),
  };
  for (const k of ["bonks", "stomps"]) if (typeof g[k] === "number") out[k] = g[k];
  if (opts.detail) out.detail = inputs;
  if (opts.trace) out.trace = bot.trace;
  return out;
}
