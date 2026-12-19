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
// game.step(dt, held), game.whistle() and game.down() (a swipe down, with or
// without the finger staying down).
//
// Where to plug things in:
//   a new move          one entry in actionList() and one line in ACT
//   a new bad outcome   a counter on the game, named in BAD_COUNTERS
//   something new that reacts to a whistle   whistleCanMatter()
// Everything else (speeds, gravity, new platforms and hazards) needs nothing
// here: the bot finds out by simulating. That rests on two things: the same
// inputs always give the same run, and a copy of the game goes on exactly
// like the original. Every run checks both (see Witness below) and says so
// in its result; tools/bot-selftest.html looks closer when it fails.
import { Game } from "../www/src/game.js";
import { CONFIG } from "../www/src/config.js";
import { levelDef } from "../www/src/levels/index.js";
import { ZONES } from "../www/src/zones/index.js";
import { rng } from "../www/src/art/ink.js";
import { cloneGame, fingerprints } from "./clone.js";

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
  holds: [0, 0.33, 0.67, 1], // press lengths tried, as fractions of the longest useful hold (0: a quick touch, which is never held)
  tap: 0.05,          // ...and one short press of this length (a quick key press); 0 for none
  gap: 0.15,          // the least time between two separate inputs (so a press the next input cuts short was held at least this long)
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
  rest: 0.45,         // rule 2: after he comes down, the next input is due no sooner than this (rhythmic rows apart)
  restFirst: true,    // ...and the safe pass takes an input that keeps to it over a wider one that does not (if its window is at least `tight`)
  restScan: 0.6,      // ...to tell, an input whose window reaches past windowCap is scanned this far later
  noise: 0,           // human-like sloppiness: every input lands up to this many ms early or late
  seed: 1,            // seed for that sloppiness
  retakes: 6,         // inputs that may be taken back at a time when a later failure has no way past
  budget: 3000000,    // simulated steps one search may spend; past that it is cut short, and the result counts it
  verify: true,       // check on every run that the copies of the game it looks ahead on can be trusted (see Witness)
  maxTime: 240,       // give up after this much game time
  // Which line it plays (E19):
  //   "safe"     the widest windows, and off the critters' heads wherever anything else will do (a
  //              stomp is the greedy line's move); notes break ties
  //   "collect"  the safe line, but among inputs whose window is at least `tight`, the one that
  //              takes the most notes
  //   "greedy"   collect, with style counted too, steered by the level's goal markers: passing a
  //              wanted goal without taking it counts as bad, like a fall
  mode: "safe",
  rich: true,         // the collector and the greedy pass move each input within its window to where it takes the most
                      // (see richest); false leaves it where the search put it (the level check's second try)
  phase: 0,           // where in a bar of the song the music clock starts, as a fraction of a bar (opts.musicOffset, in s, overrides it)
  pin: false,         // also run the pin test (see pinTest)
};

// ---------------------------------------------------------------- inputs

// Everything a player can do, as data. The planner tries each entry at each
// candidate time. A new move is one entry here and one line in ACT.
//   when   (optional) says when an entry can possibly matter, to save trials.
//   world  marks an input that changes things other than the hero (so two
//          runs with the hero in the same state may still differ).
function actionList(o) {
  const full = Math.ceil(CONFIG.jumpHoldMax / DT) + 1;
  const tap = steps(o.tap);
  // Press lengths in steps. 0 is the quick touch of the real input code: the
  // jump is asked for and the input is never held.
  const lengths = new Set(o.holds.map((f) => (f > 0 ? Math.max(1, tap, Math.round(f * full)) : 0)));
  if (tap > 0) lengths.add(tap);
  const list = [...lengths].sort((p, q) => p - q).map((hold) => ({ name: hold ? `hold:${ms(hold)}` : "tap", type: "press", hold }));
  list.push(
    // Press and keep holding: grabs hooks, glides, rides a bounce higher.
    { name: "hold", type: "press", hold: Infinity },
    { name: "release", type: "release", when: (s) => s.held },
    { name: "whistle", type: "whistle", world: true, when: whistleCanMatter },
    // Swipe down (a slide, a dive, or letting go of a hook), the finger
    // coming up with the flick...
    { name: "down", type: "down", when: downCanMatter },
    // ...or a held flick in the air: the finger stays down, so the bounce the
    // dive ends on is held (let go as a long hold is).
    { name: "down+hold", type: "down", keep: true, when: (s) => downCanMatter(s) && !s.g.hero.ground && !s.g.hero.swing },
  );
  return list;
}

// How each input reaches the game: the same calls the real input code makes
// (and nothing else: the held flag goes in with game.step). The real game's
// calls are also written on its tape, so the run can be played again.
function call(s, name) {
  s.g[name]();
  if (s.tape !== null) s.tape.calls.push(s.n, name);
}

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
    call(s, "press");
    s.held = true;
    s.holdEnd = s.n + a.hold; // a hold of 0 is over before the game sees it
    s.landed = 0;
  },
  release(s) {
    s.held = false;
    s.again = 0;
  },
  whistle(s) {
    call(s, "whistle");
  },
  down(s, a) {
    call(s, "down");
    s.again = 0;
    if (a.keep) {
      s.held = true;
      s.holdEnd = Infinity;
      s.landed = 0;
    } else s.held = false; // the finger comes up with the flick
  },
};

// A swipe down does something: on a hook (let go), on the ground (a slide;
// during one it starts its time again, and just after one it is kept for the
// next), in the air and not yet diving (dive).
function downCanMatter(s) {
  const g = s.g;
  const h = g.hero;
  if (typeof g.down !== "function" || g.state !== "play" || h.state !== "run") return false;
  if (h.swing || h.ground) return true;
  return !h.diving;
}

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
  for (const sw of list) {
    if (sw.used || !(sw.x > lo && sw.x < hi)) continue;
    // A raised lever only answers a hero standing by its base.
    if (!sw.raised || (h.ground && Math.abs(h.y - sw.y) <= (CONFIG.leverReach ?? Infinity))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- bad outcomes

// Counters on the game that mean something went wrong whenever they go up.
// Ones the game does not have (yet) are skipped. (A practice touch, oops,
// costs nothing but the combo, but it is still a miss to be avoided.)
const BAD_COUNTERS = ["falls", "hits", "bonks", "oops"];
const BAD_NAMES = ["fall", "hit", "bonk", "oops"];
const BLOCKED = 1 << 8; // pushed against a wall for too long
const SAVED = 1 << 9;   // put back on the last safe ledge without a fall being counted
const CAUGHT = 1 << 10; // the Captain meter filled up
const MISSED = 1 << 11; // the greedy pass went by a goal it wanted without taking it
const FATAL = 1 | SAVED | CAUGHT;
const SLIPS = 0b0111;   // a fall, a hit or a bonk (for the rhythm strip)
const RESPAWN_JUMP = 60; // px the hero never moves back in one step unless he was put back

function badName(bad) {
  for (let i = 0; i < BAD_NAMES.length; i++) if (bad & (1 << i)) return BAD_NAMES[i];
  if (bad & CAUGHT) return "caught";
  if (bad & SAVED) return "saved";
  if (bad & MISSED) return "missed";
  return bad & BLOCKED ? "stuck" : "bad";
}

// ---------------------------------------------------------------- goals

// The greedy pass's goal markers (E26), as checks: { at, x, kind, taken(g) }
// in the order he reaches them. A goal is judged once, when his x passes
// `at`: just past it (PAST_GOAL px past the last note or the reel), so that
// what he runs into next counts as a failure further on.
//   reel   the reel has been picked up
//   chord  every note of the prize chord at the marker is collected
//   notes  the note at the marker is collected
//   lever  the lever at the marker has been pulled
//   shelf  he is up there: his feet no lower than 30 px under the marker
// Goals on a branch the pass does not pick (wanted false) are left out.
const PAST_GOAL = 12;
function goalChecks(level) {
  const notes = level.notes;
  const near = (list, x, y) => {
    let best = null;
    let d = Infinity;
    for (const q of list) {
      const e = Math.hypot(q.x - x, (q.y ?? y) - y);
      if (e < d) {
        d = e;
        best = q;
      }
    }
    return best;
  };
  const out = [];
  for (const goal of level.goals ?? []) {
    if (!goal.wanted) continue;
    const { x, y, kind } = goal;
    if (kind === "reel") out.push({ at: x + PAST_GOAL, x, kind, taken: (g) => !!g.reel });
    else if (kind === "chord") {
      const n = near(notes.filter((q) => q.prize), x, y);
      const chord = n ? n.chord : -1;
      const at = (n ? Math.max(...notes.filter((q) => q.chord === chord).map((q) => q.x)) : x) + PAST_GOAL;
      out.push({ at, x, kind, taken: (g) => g.level.notes.every((q) => q.chord !== chord || q.collected) });
    } else if (kind === "notes") {
      const n = near(notes, x, y);
      const [nx, ny] = n ? [n.x, n.y] : [x, y];
      out.push({ at: nx + PAST_GOAL, x, kind, taken: (g) => g.level.notes.some((q) => q.x === nx && q.y === ny && q.collected) });
    } else if (kind === "lever") {
      out.push({ at: x + (CONFIG.whistleRangeBehind ?? 80) + 20, x, kind, taken: (g) => (g.level.switches ?? []).some((q) => Math.abs(q.x - x) < 60 && q.used) });
    } else if (kind === "shelf") out.push({ at: x, x, kind, taken: (g) => g.hero.y <= y + 30 });
  }
  return out.sort((p, q) => p.at - q.at);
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
      this.steady = from.steady;
      this.splash = from.splash;
      this.over = from.over;
      this.keys = from.keys;
      this.counts = from.counts.slice();
      this.limit = from.limit;
      this.grow = from.grow;
      this.hist = from.hist === null ? null : from.hist.slice();
      this.mute = from.mute;
      this.o = from.o;
      this.goals = from.goals;
      this.gi = from.gi;
      this.landN = from.landN;
      this.inN = from.inN;
    } else {
      this.n = 0;          // steps taken (the game keeps its own music clock)
      this.plan = NONE;    // timed inputs, in time order
      this.pi = 0;         // next entry of the plan
      this.held = false;   // is the jump input held
      this.holdEnd = 0;    // step at which the current hold ends by itself
      this.again = 0;      // step at which a press made during a hold lands (0: none)
      this.againA = null;
      this.landed = 0;     // steps on the ground during a long hold
      this.stuck = 0;      // steps in a row pushed against a wall
      this.steady = 0;     // the last step at which the hero was running freely on the ground
      this.splash = false;
      this.over = false;   // the run has ended (won or caught)
      this.keys = BAD_COUNTERS.filter((k) => typeof g[k] === "number");
      this.counts = this.keys.map((k) => g[k]);
      this.limit = Infinity; // hero x beyond which a culled copy has run out of level
      this.grow = null;      // (s) => true once it has given s a longer stretch of level (culled copies only)
      this.hist = null;      // inputs made since the copy was cut from the real game (culled copies only)
      this.mute = 0;         // bad outcomes up to this step are already accepted
      this.o = null;         // { stuckMax, letGo, repress } in steps, and `witness` if one is watching
      this.goals = null;     // the greedy pass's goal checks (see goalChecks), or null
      this.gi = 0;           // ...the next one to judge
      this.landN = 0;        // step at which the hero last came down on something (he starts on the ground)
      this.inN = -Infinity;  // step of the last input of the plan made
    }
    this.bad = 0;          // what went wrong on the last step, if anything
    this.bx = 0;           // ...and where the hero was when it did
    this.edge = false;     // roll() stopped where a culled copy ran out of level: nothing is known beyond
    this.tape = null;      // { calls, held }: every input given to the game (kept for the real one only)
  }

  fork() {
    const s = new Sim(cloneGame(this.g), this);
    const w = this.o.witness;
    if (w) w.copied(this.g, s.g, null);
    return s;
  }
}

// One physics step: inputs due now, the game's own step, then a look at
// what happened.
function tick(s) {
  const g = s.g;
  const n = ++s.n;
  const x0 = g.hero.x;
  if (s.again !== 0 && n >= s.again) {
    s.again = 0;
    ACT.press(s, s.againA);
  }
  const plan = s.plan;
  while (s.pi < plan.length && plan[s.pi].t <= n) {
    const e = plan[s.pi++];
    if (e.t === n) {
      ACT[e.a.type](s, e.a);
      s.inN = n;
      if (s.hist !== null) s.hist.push(e);
    }
  }
  if (s.held && n >= s.holdEnd) s.held = false;
  if (s.tape !== null) s.tape.held.push(s.held ? 1 : 0);
  const wasGround = !!g.hero.ground;
  g.step(DT, s.held);
  work++;

  const h = g.hero;
  if (h.ground && !wasGround) s.landN = n;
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
  const goals = s.goals;
  if (goals !== null) {
    while (s.gi < goals.length && h.x > goals[s.gi].at) {
      if (h.state === "run" && !goals[s.gi].taken(g)) bad |= MISSED;
      s.gi++;
    }
  }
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
  else if (s.stuck === 0 && h.ground && !h.swing && h.state === "run") s.steady = n;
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

// s has come to the end of its stretch of level: can it have a longer one?
function longer(s) {
  return s.grow !== null && s.grow(s);
}

// Play s on until step `end`, and then on until the hero is settled and not
// up against a wall. If he still is not at step `cap` that counts as bad: he
// is not getting anywhere. (No cap: stop at `end` whatever he is doing.)
// Stops early on a bad step or at the end of the run. A culled copy that
// runs out of level is given a longer stretch; only if that cannot be done
// does the roll stop there (EDGE: nothing is known about what comes next).
// With `ref` (a Prefix), also stops as soon as s is back in the very state
// the reference run was in at that step.
function roll(s, end, cap, ref = null, from = 0) {
  for (;;) {
    if (s.over) return OVER;
    if (s.n >= end) {
      if (cap <= end || (s.stuck === 0 && settled(s))) return OK;
      if (s.n >= cap) {
        s.bx = s.g.hero.x;
        return BAD;
      }
    }
    tick(s);
    if (s.bad && s.n > s.mute) return BAD;
    if (s.g.hero.x > s.limit && !longer(s)) {
      s.edge = true;
      return EDGE;
    }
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
      if ((p.bad && p.n > p.mute) || p.over || (p.g.hero.x > p.limit && !longer(p))) break;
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

// What a run has gained so far, to tell apart candidates that are otherwise
// equal: notes and the reel; the safe pass also likes style (on-beat
// landings) but stays off critters' heads where anything else will do, the
// collector takes no style, and the greedy pass takes all it can: notes and
// the reel first (a note is worth NOTE_FIRST points of style, so the style
// of a line, an on-beat landing or a stomp, only decides between lines that
// take as many notes: its pass rule counts notes).
const STOMP_COST = 100;
const NOTE_FIRST = 100;
// A whistle after a landing needs this much running first (plan 0.7: tap -> whistle).
const WHISTLE_REST = 0.3;
function scorer(mode) {
  if (mode === "greedy") return (g) => NOTE_FIRST * (g.notes + (g.reel ? 10 : 0)) + (g.bonus ?? 0) + (g.stomps ?? 0);
  if (mode === "collect") return (g) => g.notes + (g.reel ? 10 : 0) - STOMP_COST * (g.stomps ?? 0);
  return (g) => g.notes + (g.bonus ?? 0) + (g.reel ? 10 : 0) - STOMP_COST * (g.stomps ?? 0);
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

const MAX_GROW = 8; // a look-ahead copy is given more level until it reaches this many times as far as at first

const FIXED = 1;
const NOFIX = 0;
const STALE = -1;
const RETRY = 2;

// Ways on that need no further input, as Planner.viable() returns them: one
// that the simulation has proven, and one that is only a guess.
const CLEAR = Object.freeze({ evs: NONE, sure: true });
const TRUST = Object.freeze({ evs: NONE, sure: false });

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
    // The collector and the greedy pass take any fair window (from `tight` up) as good enough, and
    // then go by what they gain.
    this.COMFORT = steps(o.mode === "safe" ? o.comfort : Math.min(o.comfort, o.tight));
    this.reward = scorer(o.mode);
    this.PAYOFF = steps(o.payoff);
    this.CAP = steps(o.windowCap);
    this.FAR = Math.max(this.CAP, steps(o.restScan));
    this.TIGHT = steps(o.tight);
    this.REST = steps(o.rest);
    this.WREST = steps(WHISTLE_REST);
    this.restFirst = o.mode === "safe" && o.restFirst !== false;
    this.GAP = Math.max(1, steps(o.gap), steps(o.tap));
    this.GRACE = steps(0.25);
    // How far past the hero a culled copy must reach: his travel over the
    // longest look-ahead, plus the range of anything that acts at a distance.
    this.REACH = Math.max(CONFIG.whistleRangeAhead ?? 0, CONFIG.drumRadius ?? 0) + 250;
    this.SPAN = o.horizon + o.check + 1;

    this.grower = (s) => this.grow(s);
    this.real = new Sim(game);
    this.real.o = { stuckMax: steps(o.blockMax), letGo: steps(o.letGo), repress: Math.max(1, steps(o.repress)), witness: null };
    this.real.tape = { calls: [], held: [] }; // calls: step, name, step, name...; held: the flag of every step
    if (o.mode === "greedy") this.real.goals = goalChecks(game.level);
    this.plan = NONE;      // inputs still to come
    this.front = null;     // the plan played ahead of the real game
    this.accepted = 0;     // bad outcomes up to this step could not be avoided
    this.locked = 0;       // inputs up to this step can no longer be taken back (noise mode)
    this.lastIn = -Infinity; // step of the last input made
    this.landN = 0;        // step at which the hero last came down on something (he starts on the ground)
    this.landX = Math.round(game.hero.x); // ...and where
    this.grounded = true;
    this.vmax = 0;         // fastest the hero has been moving lately, px/s
    this.inputs = [];      // every input made: { n, t, x, action, kind, early, late, ... }
    this.log = [];
    this.trace = o.trace ? [] : null;
    this.picked = [];
    this.stats = { searches: 0, trials: 0, unfixed: 0, cut: 0, desync: 0, retakes: 0 };
    this.bans = [];        // inputs taken back: { a, lo, hi } (action, steps) not to be picked again
    this.need = 1;         // candidate times in a row a follow-up input must work at
    this.holding = null;   // the press whose hold is still going, to name its kind
    this.optAt = 0;        // next step at which optional inputs are considered
    this.optSaid = 0;      // ...and the step up to which a lever left alone has been logged
    this.spentFrom = 0;
    this.cutShort = false; // has the search in hand run out of budget
    this.witness = null;   // a Witness, if one is watching: told before and after every search
    this.noise = o.noise > 0 ? rng(o.seed) : null;
    // What the real run did, for the report: marks for the rhythm strip
    // (step, character), style events and cards (t, x), the time each chunk
    // was reached, the goals missed.
    this.marks = [];
    this.styleAt = [];
    this.cards = [];
    this.chunkAt = [];
    this.missed = [];
    this.was = { notes: game.notes, bounces: game.bounces ?? 0, style: game.styleEvents ?? 0, hint: game.hint };
    // What the frontier predicted, to check the real game against.
    this.tx = new Float64Array(1024);
    this.ty = new Float64Array(1024);
    this.tn = new Int32Array(1024).fill(-1);
    this.derive();
  }

  // A cut-down copy of the real game as it is now, good for a few seconds
  // (and at least until the hero is well past x = `past`, or as far as x =
  // `reach`). A simulation that comes to the end of it is given a longer one
  // (see grow), so the cut never decides what the planner believes.
  view(past = 0, reach = 0) {
    const R = this.real;
    const h = R.g.hero;
    const x1 = Math.max(h.x + this.ahead(this.SPAN), past + this.ahead(this.o.check + 1), reach) + this.REACH;
    const x0 = Math.min(h.x - this.REACH, (h.lastSafe ? h.lastSafe.x : h.x) - 100);
    const s = new Sim(cloneGame(R.g, { x0, x1 }), R);
    if (this.witness) this.witness.copied(R.g, s.g, { x0, x1 });
    s.limit = x1 - this.REACH;
    s.grow = this.grower;
    s.hist = [];
    s.mute = this.accepted;
    return s;
  }

  // How far the hero can get in `sec` seconds, generously.
  ahead(sec) {
    return Math.max(this.real.g.hero.speed || 0, this.vmax, 200) * 1.3 * sec;
  }

  // s, a look-ahead copy, has come to the end of its stretch of level. Put
  // it on a copy of the real game that reaches twice as far (or as far as x =
  // `reach`), brought to the same moment by the same inputs. False if that
  // cannot be done.
  grow(s, reach = 0) {
    const x = this.real.g.hero.x;
    const most = x + MAX_GROW * this.ahead(this.SPAN);
    if (s.limit >= most) return false;
    const w = this.view(0, Math.min(most, Math.max(x + 2 * (s.limit - x), reach)));
    w.plan = s.hist;
    w.pi = 0;
    while (w.n < s.n) tick(w);
    if (differ(s.g, w.g)) {
      // The longer copy plays out differently: something from beyond the
      // shorter one's end has come into play. Go by neither.
      this.stats.desync++;
      return false;
    }
    s.g = w.g;
    s.limit = w.limit;
    return true;
  }

  // `base`, or a copy of it on a stretch of level that reaches x. (Cheaper
  // than letting everything played on from it find the end one by one.)
  reaching(base, x) {
    if (base.limit >= x || base.grow === null) return base;
    const b = base.fork();
    return this.grow(b, x) ? b : base;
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
    if (h.ground && !this.grounded) {
      this.landN = n;
      this.landX = Math.round(h.x);
    }
    this.grounded = !!h.ground;
    if (h.x > x0) this.vmax = Math.max(this.vmax * 0.995, (h.x - x0) / DT);
    if (R.bad) this.log.push(`${badName(R.bad)}@${Math.round(x0)}`);
    this.record(n, x0);
    // Is the hero where the frontier said he would be? If not, the frontier
    // starts again from the real game. (This only keeps the plan usable. It
    // compares positions over the short stretch the frontier has played, so
    // it does not show that copies are faithful: the Witness does that.)
    const slot = n & 1023;
    if (this.tn[slot] === n && (this.tx[slot] !== h.x || this.ty[slot] !== h.y)) {
      this.stats.desync++;
      if (this.stats.desync <= 3) this.log.push(`desync@${Math.round(h.x)}`);
      this.derive();
    }
    const hold = this.holding;
    if (hold) {
      if (h.swing) hold.swung = true;
      else if (hold.swung && hold.rec.left === undefined) hold.rec.left = n; // the step he left the hook
      if (h.gliding) hold.glided = true;
      if (!R.held && !R.again) this.nameHold(n);
    }
    if (this.plan.length && this.plan[0].t <= n) this.plan = this.real.plan = this.plan.filter((e) => e.t > n);
    this.real.pi = 0;
  }

  // Notes what happened on real step n (the hero was at x0 before it).
  record(n, x0) {
    const R = this.real;
    const g = R.g;
    const h = g.hero;
    const was = this.was;
    if (g.notes > was.notes) this.marks.push(n, "n");
    if ((g.bounces ?? 0) > was.bounces) this.marks.push(n, "b");
    if (R.bad & SLIPS) this.marks.push(n, "!");
    if (R.bad & MISSED) this.missed.push(Math.round(x0));
    if (h.swing) this.marks.push(n, "h");
    if ((g.styleEvents ?? 0) > was.style) this.styleAt.push([+(n * DT).toFixed(2), Math.round(h.x)]);
    if (g.hint && g.hint !== was.hint) {
      const c = g.hint.hint;
      this.cards.push({ t: +(n * DT).toFixed(2), x: Math.round(h.x), text: c.text, desktop: c.desktop ?? c.text });
    }
    was.notes = g.notes;
    was.bounces = g.bounces ?? 0;
    was.style = g.styleEvents ?? 0;
    was.hint = g.hint;
    const chunks = g.level.chunks ?? NONE;
    while (this.chunkAt.length < chunks.length && h.x >= chunks[this.chunkAt.length].x0) this.chunkAt.push(+(n * DT).toFixed(2));
  }

  // An input is being made on the real game right now.
  made(e) {
    const R = this.real;
    const h = R.g.hero;
    const a = e.a;
    const n = R.n + 1;
    if (this.holding && a.type === "press") this.nameHold(n);
    const rec = { n, t: +(n * DT).toFixed(2), x: Math.round(h.x), y: Math.round(h.y), v: Math.round(h.speed || 0), action: a.name, kind: a.type, vy: Math.round(h.vy), ground: !!h.ground, ...e.win };
    if (this.lastIn > 0) rec.after = ms(n - this.lastIn); // ms since the input before
    if (this.landN > this.lastIn) {
      rec.rest = ms(n - this.landN); // ms of running since he came down
      rec.landX = this.landX;
    }
    if (e.optional) rec.optional = true;
    if (e.forced) rec.forced = true;
    if (a.type === "down") rec.kind = h.swing ? "drop" : h.ground ? "slide" : "dive";
    this.inputs.push(rec);
    this.lastIn = n;
    if (a.type === "press") this.holding = { rec, start: n, swung: false, glided: false };
  }

  // The step of the last input made or planned before step t.
  before(t) {
    let p = this.lastIn;
    for (const e of this.plan) if (e.t < t && e.t > p) p = e.t;
    return p;
  }

  // The step of the first input planned at step t or later.
  next(t) {
    let p = Infinity;
    for (const e of this.plan) if (e.t >= t && e.t < p) p = e.t;
    return p;
  }

  // A press is named by what its hold turned out to do.
  nameHold(n) {
    const hold = this.holding;
    this.holding = null;
    const len = (n - hold.start) * DT;
    hold.rec.kind = hold.swung ? "hook" : hold.glided ? "glide" : len < 0.07 ? "tap" : "hold";
    hold.rec.end = n; // the step it was let go (a hook: the release)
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
    this.stats.searches++;
    this.spentFrom = work;
    this.cutShort = false;
    if (this.witness) this.witness.before();
    const res = this.search(tf, xf, what);
    if (this.witness) this.witness.after();
    if (this.cutShort) this.stats.cut++;
    return res;
  }

  search(tf, xf, what) {
    const R = this.real;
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
    const cells = [];        // { a, t, st, reward, x, xb, tb, ok, way, chain, trust }: see trial() and choose()
    const byKey = new Map(); // a * 1e7 + t -> cell
    let from = top;
    const sweep = (lo) => {
      for (let t = from; t >= lo; t -= this.STRIDE) {
        if (this.spentOut()) break;
        from = t - this.STRIDE;
        // No input within `gap` of the one before it.
        if (t - this.before(t) < this.GAP) continue;
        const base = pre.peek(t - 1);
        for (let a = 0; a < this.actions.length; a++) {
          const act = this.actions[a];
          if (act.when && !act.when(base)) continue;
          const c = this.trial(pre, t, a, tf, xf, Math.max(t + 1, lastEv));
          cells.push(c);
          byKey.set(a * 1e7 + t, c);
        }
      }
    };
    // Look back over the whole manoeuvre that ends in the failure.
    sweep(Math.max(first, Math.min(tf - this.LOOKBACK, pre.calm() - (this.LOOKBACK >> 1))));
    let best = this.choose(pre, cells, byKey, tf, xf);
    if (!best && from >= first && !this.spentOut()) {
      // Nothing close to the failure works: look all the way back to now.
      sweep(first);
      best = this.choose(pre, cells, byKey, tf, xf);
    }
    if (this.trace) {
      const picked = this.picked.splice(0);
      const n = [0, 0, 0];
      for (const c of cells) n[c.st]++;
      const w = best && best.win;
      const b = best ? `${best.act.name} in ${((best.t - R.n) * DT).toFixed(2)}s -${w ? ms(w.early) : "?"}+${w ? ms(w.late) : "?"}${w && w.limit ? ` (as early as it can be: ${w.limit === "now" ? "seen late" : "the input before"})` : ""}${w && w.unsure ? " ON TRUST" : ""}` : "NONE";
      this.trace.push(`t=${this.time.toFixed(2)} x=${Math.round(R.g.hero.x)} ${what} in ${((tf - R.n) * DT).toFixed(2)}s: clean ${n[CLEAN]} maybe ${n[MAYBE]} fail ${n[FAIL]} -> ${b} (${this.spent()} steps${this.cutShort ? ", CUT SHORT" : ""})`, ...picked);
    }
    if (best) {
      if (best.win && best.win.later) best.win.far = best.win.later(this.FAR);
      if (this.o.mode !== "safe" && this.o.rich !== false && best.win && !best.win.unsure) this.richest(pre, best, tf);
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
    const got = this.reward(s.g);
    const x = s.g.hero.x;
    if (r === OK) r = roll(s, end, end + this.SETTLE, ref, cmpFrom);
    if (r === SAME) return { a, t, st: FAIL, reward: got, x: 0, xb: xf, tb: tf, ok: undefined };
    // Out of level: it got a long way, but how it goes on is not known.
    if (r === EDGE) return { a, t, st: MAYBE, reward: got, x: 0, xb: s.g.hero.x, tb: s.n, ok: undefined };
    if (r !== BAD) return { a, t, st: CLEAN, reward: got, x, xb: Infinity, tb: Infinity, ok: undefined };
    return { a, t, st: this.past(s, xf, tf) ? MAYBE : FAIL, reward: got, x: 0, xb: s.bx, tb: s.n, ok: undefined };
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
      picks.push({ cell: mid, width: run.length * S, rank: mid.st === CLEAN ? 2 : mid.xb - xf >= far ? 1 : 0, lo: run[0].t, hi: run[run.length - 1].t, rushed: 0 });
    }
    // The safe pass (o.restFirst): runs whose input would be due too soon
    // after a landing (rule 2, its window guessed from the run itself) are
    // measured after the others.
    if (this.restFirst) {
      for (const p of picks) {
        const t = p.cell.t;
        p.rushed = this.rushed(pre, { t, early: t - p.lo, late: p.hi - t, later: (cap) => Math.min(cap, p.hi - t) }, this.actions[p.cell.a]) ? 1 : 0;
      }
    }
    // Runs that get clearly past the failure come first, the widest (up to
    // comfortable) before the rest, and clean ones before ones that need a
    // follow-up when they are as wide. Where nothing else tells two apart,
    // letting go comes before pressing: it asks less of a player.
    const cap = (w) => Math.min(w, this.COMFORT);
    const tier = (p) => (p.rank > 0 ? 1 : 0);
    const ask = (p) => (this.actions[p.cell.a].type === "release" ? 0 : 1);
    picks.sort((p, q) => tier(q) - tier(p) || p.rushed - q.rushed || cap(q.width) - cap(p.width) || q.rank - p.rank || q.cell.reward - p.cell.reward || q.cell.x - p.cell.x || q.width - p.width || ask(p) - ask(q) || p.cell.a - q.cell.a || p.cell.t - q.cell.t);

    if (this.trace && o.trace > 2) this.picked.push(`    (${picks.length} runs: ${picks.slice(0, 14).map((p) => `${this.actions[p.cell.a].name}@${((p.cell.t - this.real.n) * DT).toFixed(2)}/w${ms(p.width)}/r${p.rank}/n${p.cell.reward}`).join(" ")})`);
    let best = null;
    let trust = null; // the first candidate that only looks as if it leads somewhere
    let tried = 0;
    const end = tf + this.CHECK;
    const consider = (cell) => {
      const act = this.actions[cell.a];
      const ev = { t: cell.t, a: act };
      let way = null;
      if (cell.st !== CLEAN) {
        if (cell.ok === undefined) {
          const way = this.viable(pre.peek(cell.t - 1), [ev], xf, tf, o.depth, end, end);
          cell.ok = !!way && way.sure;
          cell.trust = !!way && !way.sure;
          cell.way = way;
          cell.chain = way ? way.evs : null;
        }
        if (!cell.ok) {
          if (cell.trust && !trust) trust = cell;
          return false;
        }
        way = cell.way ?? null;
      }
      tried++;
      const win = o.windows ? this.measure(pre, cell.t, act, way, tf, xf, (t) => byKey.get(cell.a * 1e7 + t)) : null;
      const t = win ? win.t : cell.t;
      const width = win ? win.early + win.late : 0;
      const cand = { t, act, win, score: cap(width), reward: cell.reward, x: cell.x, rushed: false };
      if (this.restFirst && win && !win.unsure) cand.rushed = this.rushed(pre, win, act);
      // A fair window that keeps rule 2 first, then a fair one that does not, then the rest;
      // within each, the widest (up to comfortable), then the notes, then the furthest.
      const rank = (c) => (c.score < this.TIGHT ? 0 : c.rushed ? 1 : 2);
      if (!best || rank(cand) > rank(best) || (rank(cand) === rank(best) && (cand.score > best.score || (cand.score === best.score && (cand.reward > best.reward || (cand.reward === best.reward && cand.x > best.x)))))) best = cand;
      return true;
    };
    // First ask that any follow-up input a candidate needs has room for
    // error too; only if nothing passes, take a follow-up that just works.
    // Enough candidates have been measured once one is comfortable; a few
    // will do if the best is not tight, and more are tried while it is.
    const enough = () => best && (!o.windows || (best.score >= this.COMFORT && !best.rushed) || tried >= o.picks * (best.score < this.TIGHT || best.rushed ? 3 : 1));
    for (this.need = Math.max(1, o.room | 0); ; this.need = 1) {
      for (const p of picks) {
        if (enough() || this.spentOut(2)) break;
        const got = consider(p.cell);
        if (this.trace && o.trace > 1) this.picked.push(`    pick ${this.actions[p.cell.a].name} in ${((p.cell.t - this.real.n) * DT).toFixed(2)}s width ${ms(p.width)} rank ${p.rank} reward ${p.cell.reward} room ${this.need} -> ${got ? `best ${ms(best.score)}` : p.cell.trust ? "not proven" : "not viable"}${p.cell.chain && p.cell.chain.length ? ` then ${p.cell.chain.map((e) => `${e.a.name}@${((e.t - this.real.n) * DT).toFixed(3)}`).join(",")}` : ""}`);
      }
      if (best || this.need === 1) break;
      for (const c of cells) if (c.st === MAYBE) c.ok = undefined;
    }
    if (!best) {
      // No run held up at its middle: try whatever else got past the failure.
      for (const c of cells) {
        if (!live(c)) continue;
        if (this.spentOut(2) || consider(c)) break;
      }
    }
    if (!best && trust) {
      // Nothing is proven to lead anywhere. Go by the best guess, and say so:
      // an input made on trust has no timing window to report.
      const act = this.actions[trust.a];
      best = { t: trust.t, act, win: o.windows ? { t: trust.t, early: 0, late: 0, limit: null, unsure: true } : null, score: 0, reward: trust.reward, x: trust.x };
    }
    return best;
  }

  // Rule 2 as runBot judges it, for an input about to be chosen (the safe
  // pass, o.restFirst): would one with this window be due sooner after the
  // landing before it than o.rest (WHISTLE_REST for a whistle)? Slides are
  // due at the end of their window, dives and drops never count, nor does
  // an input in a rhythmic row or one with no landing since the input
  // before it.
  rushed(pre, win, act) {
    const s = pre.at(win.t - 1);
    if (!s || !(s.landN > s.inN)) return false;
    const h = s.g.hero;
    let kind = act.type;
    if (kind === "down") {
      if (!h.ground) return false;
      kind = "slide";
    }
    if ((s.g.level.rows ?? NONE).some(([a, b]) => h.x >= a && h.x <= b)) return false;
    const rest = win.t - s.landN;
    const need = kind === "whistle" ? this.WREST : this.REST;
    const capped = win.early >= this.CAP || win.late >= this.CAP;
    if (kind === "slide") return rest + win.late < need && (win.late < this.CAP || rest + win.later(this.FAR) < need);
    if (!capped) return rest < need;
    if (rest + win.late - this.TIGHT >= need) return false;
    return win.late < this.CAP || rest + win.later(this.FAR) - this.TIGHT < need;
  }

  // The collector and the greedy pass: the input is made at the moment of
  // its window that takes the most (notes, style), the middle if none takes
  // more. Only where in the window the input falls changes, not its width.
  // A window measured to its cap (windowCap) may reach further: on that
  // side the scan goes on, up to restScan from where the search put the
  // input, for as long as the input alone still gets cleanly past the
  // failure (so a greedy take-off a long way before a one-way shelf is
  // found as well as the one under it).
  richest(pre, best, tf) {
    const w = best.win;
    const sample = tf + this.PAYOFF;
    const end = tf + this.CHECK;
    const play = (t, clean) => {
      const s = pre.at(t - 1);
      if (!s) return -Infinity;
      s.plan = [{ t, a: best.act }];
      s.pi = 0;
      let r = roll(s, sample, 0);
      if (clean && r === OK) r = roll(s, end, end + this.SETTLE);
      if (clean && r !== OK && r !== OVER) return -Infinity;
      return this.reward(s.g);
    };
    let top = best.t;
    let most = play(best.t, false);
    const take = (t, v) => {
      if (v > most || (v === most && Math.abs(t - best.t) < Math.abs(top - best.t))) {
        most = v;
        top = t;
      }
    };
    for (let t = best.t - w.early; t <= best.t + w.late; t += 2) {
      if (t === best.t || t > pre.to + 1) continue;
      take(t, play(t, false));
    }
    // Past a capped side: lo/hi end up as the first time found not to work
    // (or stay infinite if the scan ran out first).
    const reach = steps(this.o.restScan);
    let lo = -Infinity;
    let hi = Infinity;
    if (w.early >= this.CAP) {
      let prev = Math.max(this.lastIn, this.locked);
      for (const e of this.plan) if (e.t < best.t) prev = Math.max(prev, e.t);
      const floor = Math.max(pre.n0 + 1, prev + this.GAP);
      for (let t = best.t - w.early - 2; t >= best.t - reach; t -= 2) {
        const v = t < floor ? -Infinity : play(t, true);
        if (v === -Infinity) {
          lo = t;
          break;
        }
        take(t, v);
      }
    }
    if (w.late >= this.CAP) {
      for (let t = best.t + w.late + 2; t <= best.t + reach; t += 2) {
        const v = t > Math.min(pre.to + 1, tf - 1) ? -Infinity : play(t, true);
        if (v === -Infinity) {
          hi = t;
          break;
        }
        take(t, v);
      }
    }
    if (top === best.t) return;
    const a = w.early >= this.CAP ? lo + 2 : best.t - w.early;
    const b = w.late >= this.CAP ? hi - 2 : best.t + w.late;
    w.early = Math.min(this.CAP, top - a);
    w.late = Math.min(this.CAP, b - top);
    w.t = top;
    best.t = top;
  }

  spent() {
    return work - this.spentFrom;
  }

  // Has the search in hand used up its budget (k times over)? If so it is cut
  // short from here on, which the result of the run counts.
  spentOut(k = 1) {
    if (work - this.spentFrom <= this.o.budget * k) return false;
    this.cutShort = true;
    return true;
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
  // Returns null if the run stays clean, else the simulation where it went
  // bad (or, with s.edge set, where it ran out of level: nothing is proven).
  fails(base, evs, end) {
    const s = base.fork();
    s.plan = evs;
    s.pi = 0;
    const r = roll(s, end, end + this.SETTLE);
    return r === BAD || r === EDGE ? s : null;
  }

  // Do the inputs `rest` show a way on after `ev`, of the kind viable()
  // finds: each gets past the failure that the inputs before it run into
  // (f = { x, n }: the one `ev` runs into alone), and the run then stays
  // clean? `end` and `goal` as in viable().
  leads(base, ev, rest, f, end, goal) {
    const evs = [ev];
    let { x, n } = f;
    for (const e of rest) {
      evs.push(e);
      end = Math.max(end, n + this.TAIL);
      const s = this.fails(base, evs.slice(), end);
      if (!s) return true;
      if (s.edge || !this.past(s, x, n)) return false;
      // At the limit of depth, as in viable(): clean as far as was asked, and back on the ground.
      if (evs.length >= this.o.depth) return s.steady >= n && s.steady >= goal;
      x = s.bx;
      n = s.n;
    }
    return false;
  }

  // Is there a clean way on from `base` (the state just before evs[0]) once
  // evs are made? xOld and tOld are where and when the failure this is meant
  // to get past happens; `ref` is the replay that ran into it.
  //
  // Returns null, or { evs, sure }: the further inputs that show the way
  // (often none) and whether it is proven. Proven means simulated: with evs
  // and those inputs the run stays clean to step `end` and on until the hero
  // is running on the ground again. A way is not proven when the search ran
  // out of depth, budget or level before it got that far; then it is only a
  // guess that the hero got somewhere. (`goal` is the `end` of the outermost
  // call: at the limit of depth, a run that was clean that far, and then put
  // the hero back on the ground past the failure, has still shown what the
  // outermost call asks for.)
  viable(base, evs, xOld, tOld, depth, end, goal, ref = null) {
    const got = this.attempt(base, evs, xOld, tOld, depth, end, goal, ref);
    return got instanceof Sim ? this.further(base, evs, got, depth, end, goal) : got;
  }

  // The first half of viable(): play evs and see. Returns viable()'s answer
  // if that settles it. Otherwise evs get past the failure and run into
  // another that a further input may get past: then it returns the
  // simulation, stopped there, for further() to take up.
  attempt(base, evs, xOld, tOld, depth, end, goal, ref) {
    const s = base.fork();
    s.plan = evs;
    s.pi = 0;
    const first = evs[0];
    const r = roll(s, end, end + this.SETTLE, first.a.world ? null : ref, first.t + 1);
    if (r === SAME) return null; // it changed nothing
    if (r === EDGE) return TRUST; // out of level: not proven
    if (r !== BAD) return CLEAR;
    if (!this.past(s, xOld, tOld)) return null; // it did not help
    if (depth <= 1 || this.spentOut()) {
      // Out of depth or patience: what the next failure needs is not looked into.
      const landed = s.steady >= tOld;
      if (landed && s.steady >= goal) return CLEAR;
      return landed || s.bx - xOld >= this.far(s) ? TRUST : null;
    }
    return s;
  }

  // The second half of viable(): with evs the run goes bad where s stopped.
  // Look for the further input that gets past that: the latest one that
  // works, and that still works when made a stride or two earlier (room for
  // error). One that is proven goes before one that is not.
  further(base, evs, s, depth, end, goal) {
    const tb = s.n;
    const xb = s.bx;
    const next = Math.max(end, tb + this.TAIL); // every follow-up tried is played out to here
    const pre = new Prefix(this.reaching(base, xb + this.ahead((next - tb) * DT + 1)), evs, tb - 1, this.STRIDE);
    const S = this.STRIDE;
    const floor = evs[evs.length - 1].t + this.GAP;
    const lo = Math.max(floor, Math.min(tb - this.LOOKBACK, pre.calm() - (this.LOOKBACK >> 1)));
    const acts = this.actions;
    // An input is first only played out (quick: what attempt() says), and
    // looked into further (sub: what viable() says) only once that is known
    // to be worth it.
    const tried = new Map();
    const quick = (t, i) => {
      const key = i * 1e7 + t;
      let v = tried.get(key);
      if (v === undefined) {
        const b = pre.peek(t - 1);
        v = b && (!acts[i].when || acts[i].when(b)) ? this.attempt(b, [{ t, a: acts[i] }], xb, tb, depth - 1, next, goal, pre) : null;
        tried.set(key, v);
      }
      return v;
    };
    const sub = (t, i) => {
      let v = quick(t, i);
      if (v instanceof Sim) {
        v = this.further(pre.peek(t - 1), [{ t, a: acts[i] }], v, depth - 1, next, goal);
        tried.set(i * 1e7 + t, v);
      }
      return v;
    };
    let guess = null;
    const top = pre.floor(tb - 1) + 1;
    const need = this.need;
    for (let t = top; t >= lo; t -= S) {
      if (t - (need - 1) * S < floor) break; // no room left for the times before it
      // Of any `need` times in a row, one is a multiple of `need` strides
      // from the top: that one is looked at first. Where nothing works, one
      // look then settles `need` times.
      const key = t - ((need - 1 - (((top - t) / S) % need) + need) % need) * S;
      for (let i = 0; i < acts.length; i++) {
        if (!quick(key, i)) continue;
        let n = 0;
        while (n < need && quick(t - n * S, i)) n++;
        if (n < need || !sub(key, i)) continue;
        n = 0;
        while (n < need && sub(t - n * S, i)) n++;
        if (n < need) continue;
        // The middle of that room if it is proven there, else wherever in it it is.
        const mid = t - (n >> 1) * S;
        let at = mid;
        for (let k = 0; k < n && !sub(at, i).sure; k++) if (sub(t - k * S, i).sure) at = t - k * S;
        const way = { evs: [{ t: at, a: acts[i] }, ...sub(at, i).evs], sure: sub(at, i).sure };
        if (way.sure) return way;
        guess ??= way;
      }
    }
    return guess;
  }

  // How many steps earlier and later the input could be made and still leave
  // a clean way on (each capped), after moving it to the middle of that
  // window. cellAt(t) gives the trial the search already made at t, if any;
  // `ok(base, ev)` replaces the test for optional inputs.
  //
  // Only what was simulated counts: a time is good if the run then stays
  // clean, alone or with follow-up inputs of the kind viable() finds. The
  // early side also ends at the earliest moment the input could be made at
  // all: `gap` after the input before it, or now if the failure was only
  // seen late. Nothing is added for what lies beyond; `limit` says which of
  // the two it was ("input" or "now").
  //
  // The window is the time in which the input does its job. A time at which
  // it no longer gets the hero past the failure it is for is outside it, even
  // where no harm comes of the input and making it again would still save
  // the run (a press in the air, say, too long before landing to count). So
  // the window says how exactly an input has to be timed, and is a lower
  // bound on the times a run could still recover from.
  //
  // Times at which the input needs no follow-up at all are counted first; if
  // they make a comfortable window, that is the answer. Otherwise times that
  // need a follow-up input count too. That follow-up must not hinge on one
  // exact moment: it has to work over a whole stride of times. (Less than
  // `room` asks of the input that is picked: the point here is only that
  // the planner, or a player, could find the way on again from there. How
  // tight the follow-up is shows in its own window, once it is made.) This
  // is looked into in full at the edges of the window and at the time the
  // input is put; in between, one follow-up that works is enough.
  measure(pre, tc, act, way, tf, xf, cellAt = null, ok = null) {
    const S = this.STRIDE;
    const HALF = Math.max(1, S >> 1);
    const CAP = this.CAP;
    const now = pre.n0 + 1;
    let prev = Math.max(this.lastIn, this.locked); // the input before this one
    let ceil = tf;
    let dropped = Infinity; // the first input of the plan that this one replaces
    for (const e of this.plan) {
      if (e.t < tc) prev = Math.max(prev, e.t);
      else if (ok) ceil = Math.min(ceil, e.t - this.GAP); // an optional input keeps the ones after it
      else dropped = Math.min(dropped, e.t);
    }
    const floor = Math.max(now, prev + this.GAP);
    // States from there on must not include the inputs this one replaces.
    let late = null;
    const state = (n) => {
      if (n < dropped) return pre.at(n);
      if (!late) late = new Prefix(pre.at(dropped - 1), NONE, tc + 2 * CAP + S, S);
      return late.at(n);
    };
    const end = tf + this.CHECK;
    // Where the input, made at step t and with nothing after it, runs into
    // trouble: t -> { x, n }.
    const trouble = new Map();
    // Follow-up inputs that worked for a time already tested: tried first.
    const chains = way && way.evs.length ? [way.evs] : [];
    const via = new Map(); // t -> the follow-ups that time was passed with, as long as their room has not been looked at
    // The kind of input (its type) the way on that time was passed with
    // starts with; none for a time that needs no follow-up. The planned way
    // (the one the search found at tc) starts with `planned`: a time saved
    // only by a follow-up of another kind (a late tap saved by a dive, say)
    // is in the window, but is no reason to move the input towards it (see
    // scan).
    const how = new Map();
    const planned = way && way.evs.length ? way.evs[0].a.type : null;
    const aside = (t) => planned !== null && how.has(t) && how.get(t) !== null && how.get(t) !== planned;
    // A fresh search for a way on from the input at step t.
    const fresh = (t, base) => {
      const keep = this.need;
      this.need = Math.min(keep, 2); // two candidate times in a row: a stride of room
      const found = this.viable(base, [{ t, a: act }], xf, tf, this.o.depth, end, end);
      this.need = keep;
      if (!found || !found.sure) return false; // a guess is not a window
      how.set(t, found.evs.length ? found.evs[0].a.type : null);
      if (found.evs.length) {
        chains.unshift(found.evs);
        if (chains.length > 3) chains.pop();
      }
      return true;
    };
    const follow = (t) => {
      const base = state(t - 1);
      const f = trouble.get(t);
      if (f) {
        for (const ch of chains) {
          if (ch[0].t - t < this.GAP || !this.leads(base, { t, a: act }, ch, f, end, end)) continue;
          via.set(t, ch);
          how.set(t, ch[0].a.type);
          return true;
        }
      }
      return fresh(t, base);
    };
    // Does step t hold up when looked at closely? If it was passed with
    // known follow-ups, the first of them must work over a stride of times
    // around the one it has (or else a fresh search must find another way).
    const firm = (t) => {
      const ch = via.get(t);
      if (ch === undefined) return true;
      via.delete(t);
      const base = state(t - 1);
      const f = trouble.get(t);
      const works = (w) => w - t >= this.GAP && (ch.length < 2 || ch[1].t - w >= this.GAP) && this.leads(base, { t, a: act }, [{ t: w, a: ch[0].a }, ...ch.slice(1)], f, end, end);
      const w = ch[0].t;
      const before = works(w - HALF);
      const after = works(w + HALF);
      if ((before && after) || (after && works(w + 2 * HALF)) || (before && works(w - 2 * HALF))) return true;
      const good = fresh(t, base);
      memo.set(t, good ? 1 : 0);
      return good;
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
          else if (cell !== undefined && cell.ok === true) {
            v = 1;
            how.set(t, cell.chain && cell.chain.length ? cell.chain[0].a.type : null);
          }
          else if (cell !== undefined) {
            // (Even if the search found no way on with all the room it asks for.)
            v = -1;
            trouble.set(t, { x: cell.xb, n: cell.tb });
          } else {
            const base = state(t - 1);
            if (base && (!act.when || act.when(base))) {
              if (ok) v = ok(base, { t, a: act }) ? 2 : 0;
              else {
                const s = this.fails(base, [{ t, a: act }], end);
                if (!s) v = 2;
                else if (s.edge) v = -1; // not known: follow() will say no unless it can be shown
                else if (this.past(s, xf, tf)) {
                  v = -1;
                  trouble.set(t, { x: s.bx, n: s.n });
                }
              }
            }
          }
        }
        memo.set(t, v);
      }
      if (v === -1 && deep) {
        v = follow(t) ? 1 : 0;
        memo.set(t, v);
      }
      return v;
    };
    const scan = (deep) => {
      const good = (t) => grade(t, deep) >= (deep ? 1 : 2);
      // How far from `from` the input stays good in one direction (up to
      // `cap` steps): in half strides first, then halving the last one to
      // find the edge to the step.
      // (`ok`: the test, good unless said otherwise.)
      const reach = (from, dir, cap = CAP, ok = good) => {
        let k = 0;
        while (k < cap) {
          const next = Math.min(cap, k + HALF);
          if (ok(from + dir * next)) {
            k = next;
            continue;
          }
          let hi = next;
          while (hi - k > 1) {
            const mid = (k + hi) >> 1;
            if (ok(from + dir * mid)) k = mid;
            else hi = mid;
          }
          break;
        }
        return k;
      };
      // ...and the edge must hold up when looked at closely: if it does
      // not, the edge is the furthest time towards it that does.
      const edge = (from, dir, cap = CAP, ok = good) => {
        let k = reach(from, dir, cap, ok);
        if (k > 0 && !firm(from + dir * k)) {
          let lo = 0;
          while (k - lo > 1) {
            const mid = (lo + k) >> 1;
            if (ok(from + dir * mid) && firm(from + dir * mid)) lo = mid;
            else k = mid;
          }
          k = lo;
        }
        return k;
      };
      // The input is put in the middle of the times at which the planned way
      // on still works. Times that only a follow-up of another kind saves
      // (aside) count towards its window, but do not pull it towards them:
      // there it would leave the planned way, and the next input of that
      // way could be left with too little room.
      const same = (t) => good(t) && !aside(t);
      let t = tc;
      let early = 0;
      let after = 0;
      let e2 = 0;
      let a2 = 0;
      for (let pass = 0; pass < 4; pass++) {
        early = edge(t, -1);
        after = edge(t, 1);
        e2 = planned === null ? early : edge(t, -1, CAP, same);
        a2 = planned === null ? after : edge(t, 1, CAP, same);
        // Move towards the middle of what was found, in whole strides so that
        // tests already made stay useful.
        const shift = Math.trunc((a2 - e2) / 2 / S) * S;
        if (!shift || !same(t + shift) || !firm(t + shift)) break;
        t += shift;
      }
      if (e2 < CAP && a2 < CAP) {
        // Both edges are known: the middle, to the step.
        const mid = t + ((a2 - e2) >> 1);
        if (mid !== t && same(mid) && firm(mid)) {
          early += mid - t;
          after -= mid - t;
          t = mid;
        }
      }
      if (planned !== null) {
        // The window itself is every time that works, measured from there.
        early = edge(t, -1);
        after = edge(t, 1);
      }
      // Did the early side end at the floor rather than at a failure?
      const limit = early < CAP && t - early - 1 < floor ? (floor > now ? "input" : "now") : null;
      // How much later the input still works, looking past the cap (up to
      // `cap` steps). Asked only of the input that is made, for the rest
      // before it (see runBot): it does not change the window or the plan.
      const later = (cap) => (after < CAP ? after : edge(t, 1, cap));
      return { t, early, late: after, limit, later };
    };
    if (grade(tc, false) === 2) {
      const win = scan(false);
      if (win.early + win.late >= this.COMFORT) return win;
    }
    return scan(true);
  }

  // Put an input in the plan. Later inputs are dropped: the frontier will
  // ask for them again if they are still needed.
  commit(t, act, win, extra = null) {
    const now = this.real.n;
    if (this.noise) {
      // A sloppy player: the input lands a little early or late (though not
      // on top of the one before), and cannot be taken back.
      const off = Math.round(((this.noise() * 2 - 1) * this.o.noise) / 1000 / DT);
      t = Math.max(now + 1, Math.max(this.locked, this.lastIn) + this.GAP, t + off);
      this.locked = t;
    }
    const ev = { t, a: act, win: null, ...extra };
    if (win) {
      // In ms, as measured: nothing is added for a side that could not be scanned.
      ev.win = { early: ms(win.early), late: ms(win.late) };
      if (win.far !== undefined) ev.win.far = ms(win.far);
      if (win.limit) ev.win.limit = win.limit;
      if (win.unsure) ev.win.unsure = true;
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
      if (this.spentOut(2)) break;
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
      if (this.witness) this.witness.before();
      const made = this.offer(opt, act);
      if (this.witness) this.witness.after();
      if (made) {
        this.optAt = 0;
        return;
      }
    }
  }

  // Put the optional input `act` in the plan if there is a good moment for it
  // within the horizon. True if it did.
  offer(opt, act) {
    const R = this.real;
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
      const r = roll(s, end, end + this.SETTLE);
      return r !== BAD && r !== EDGE;
    };
    // The first stretch of times at which it pays and keeps `gap` from the
    // inputs around it; aim a little way into it. An optional input is only
    // made where it has room for error: with less than `tight`, try the next
    // stretch, or leave it for now.
    const fits = (t) => t >= first && t - this.before(t) >= this.GAP && this.next(t) - t >= this.GAP;
    let run = 0;
    let start = 0;
    let cramped = false;
    for (let t = pre.n0 + 1; ; t += this.STRIDE) {
      if (t <= pre.to && fits(t) && pays(pre.peek(t - 1), { t, a: act })) {
        if (!run) start = t;
        run++;
        continue;
      }
      if (run) {
        const at = start + Math.min(run >> 1, Math.ceil(this.COMFORT / 2 / this.STRIDE)) * this.STRIDE;
        const win = this.o.windows ? this.measure(pre, at, act, null, pre.to, 0, null, pays) : null;
        if (!win || win.early + win.late >= this.TIGHT) {
          this.commit(win ? win.t : at, act, win, { optional: true });
          return true;
        }
        cramped = true;
        run = 0;
      }
      if (t > pre.to) break;
    }
    if (cramped && R.n >= this.optSaid) {
      this.optSaid = R.n + steps(3);
      this.log.push(`no-room:${act.name}@${Math.round(R.g.hero.x)}`);
    }
    return false;
  }
}

// ---------------------------------------------------------------- the witness

// A fresh game of level def (zone: a zone for a daily course), its music
// clock starting at musicOffset s.
function newGame(def, zone, done, musicOffset = 0) {
  const g = new Game({ sfx() {}, haptic() {}, win: done, lose: done });
  g.load(def, { ...(zone ? { zone } : {}), musicOffset });
  return g;
}

// What two games are compared by.
const FACTS = [
  ["hero x", (g) => g.hero.x],
  ["hero y", (g) => g.hero.y],
  ["hero vy", (g) => g.hero.vy],
  ["hero state", (g) => g.hero.state],
  ["meter", (g) => g.meter],
  ["notes", (g) => g.notes],
  ["bonus", (g) => g.bonus],
  ["falls", (g) => g.falls],
  ["hits", (g) => g.hits],
  ["bonks", (g) => g.bonks],
  ["oops", (g) => g.oops],
  ["stomps", (g) => g.stomps],
  ["state", (g) => g.state],
];

// How game b differs from game a ("" if it does not).
function differ(a, b) {
  for (let i = 0; i < FACTS.length; i++) {
    const u = FACTS[i][1](a);
    const v = FACTS[i][1](b);
    if (u !== v && !(u !== u && v !== v)) return `${FACTS[i][0]} ${v} instead of ${u}`;
  }
  return "";
}

const MARK = 64;       // steps between the fingerprints the Witness takes of the real game
const COPY_EVERY = 16; // one in this many of the planner's copies is compared with what it was made from

// Everything the bot knows it learned from copies of the game, so every run
// checks that they can be trusted, in four ways. (A fingerprint is a number
// made from the whole state of the hero, of the game's own fields or of a
// list of the level; see fingerprints() in clone.js.)
//   true        One in COPY_EVERY of the copies the planner makes is compared
//               with what it was made from, right away: all fingerprints
//               must agree. Shows up state that copying loses or garbles.
//   alongside   A copy like the ones the planner looks ahead on (cut down to
//               the stretch of level around the hero, then copied again) is
//               given the real game's inputs and must stay exactly like it
//               for as long as the hero is in its stretch of level. Then the
//               next copy is made. Shows up what fingerprints cannot see:
//               state kept outside the game, and a stretch cut too short.
//   untouched   A search plays thousands of copies. The fingerprints of the
//               real game must be the same after it as before. If not,
//               copies share state with the real game.
//   once more   Afterwards the same inputs are played on a fresh game with
//               no copies about. The run must come out the same, and every
//               half second on the way the fingerprints must be as they
//               were. If not, looking ahead has changed the real game after
//               all, or the game does not play the same way every time
//               (something in its state is random).
// `problem` says what went wrong, if anything. tools/bot-selftest.html does
// the same more slowly, and with full copies.
class Witness {
  constructor(bot) {
    this.bot = bot;
    bot.witness = this;
    bot.real.o.witness = this; // every Sim made from the real one has the same `o`
    this.problem = "";
    this.copy = null; // { g, from, limit }
    this.ci = 0;      // calls on the tape that the copy has had
    this.copies = 0;
    this.made = 0;    // copies the planner has made
    this.marks = [];  // fingerprints of the real game after every MARK steps
    this.was = null;  // ...and from just before the search in hand
  }

  // The planner calls this with every copy it makes: b has just been made
  // of a (cut down to the stretch of level `cull`, if that is given). Copies
  // cut from the real game are all looked at, of the rest one in COPY_EVERY.
  copied(a, b, cull) {
    if ((cull === null && ++this.made % COPY_EVERY !== 0) || this.problem) return;
    const p = fingerprints(a, cull);
    const q = fingerprints(b, cull);
    for (const k in p) {
      if (p[k] === q[k]) continue;
      this.problem = `a copy of the game is not like the game it was made from (${k} differs, in a copy made with the hero at x=${Math.round(a.hero.x)}): copying loses state`;
      return;
    }
  }

  // The planner calls these around every search.
  before() {
    if (!this.problem) this.was = fingerprints(this.bot.real.g);
  }

  after() {
    const was = this.was;
    this.was = null;
    if (this.problem || !was) return;
    const now = fingerprints(this.bot.real.g);
    for (const k in was) {
      if (was[k] === now[k]) continue;
      this.problem = `looking ahead changed the real game (${k} was not the same after the search at ${this.bot.time.toFixed(1)} s as before it): copies share state with the game`;
      return;
    }
  }

  // Call after every step of the real game.
  step() {
    if (this.problem) return;
    const R = this.bot.real;
    const n = R.n;
    if (n % MARK === 0) this.marks.push(fingerprints(R.g));
    const calls = R.tape.calls;
    const c = this.copy;
    if (c) {
      for (; this.ci < calls.length; this.ci += 2) c.g[calls[this.ci + 1]]();
      c.g.step(DT, R.tape.held[n - 1] === 1);
      if (R.g.hero.x > c.limit) this.copy = null; // the hero has left its stretch of level
      else {
        const d = differ(R.g, c.g);
        if (d) this.problem = `a copy of the game made at ${(c.from * DT).toFixed(1)} s is not like the game ${((n - c.from) * DT).toFixed(2)} s later (${d})`;
      }
    }
    if (!this.copy && !R.over) {
      const v = this.bot.view();
      this.copy = { g: v.fork().g, from: n, limit: v.limit };
      this.ci = calls.length;
      this.copies++;
    }
  }

  // Call when the run is over, with what it was a run of.
  again(def, zone, result) {
    if (this.problem) return;
    const tape = this.bot.real.tape;
    let res = null;
    const g = newGame(def, zone, (r) => (res = r), this.bot.real.g.musicOffset);
    const calls = tape.calls;
    let d = "";
    for (let n = 1, c = 0; n <= tape.held.length && !d; n++) {
      for (; c < calls.length && calls[c] === n; c += 2) g[calls[c + 1]]();
      g.step(DT, tape.held[n - 1] === 1);
      if (n % MARK === 0) {
        const was = this.marks[n / MARK - 1];
        const now = fingerprints(g);
        for (const k in was) if (was[k] !== now[k]) d ||= `${k} is not the same after ${(n * DT).toFixed(1)} s`;
      }
    }
    d ||= differ(this.bot.real.g, g) || (JSON.stringify(res) !== JSON.stringify(result) ? "another result" : "");
    if (d) this.problem = `the same inputs on a fresh game give another run (${d}): looking ahead changes the real game, or something in the game is random`;
  }
}

// The planner's parts, for tools/bot-selftest.html and for experiments.
export const lab = { effort: () => work, Sim, Prefix, Planner, Witness, tick, roll, settled, actionList, differ, steps, DT };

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
 *   minWindow      the narrowest timing window among the inputs the run
 *                  needed, in ms: how much earlier plus how much later the
 *                  input could have come and still done its job, as measured
 *                  (each side scanned up to windowCap), and minWindowAt, its
 *                  x. A window is a lower bound (see measure): from `comfort`
 *                  up, only times at which the input needs no follow-up are
 *                  counted
 *   tight          how many of them had a window under `tight`; of those,
 *                  `cramped` had no room because the input before was close,
 *                  and `seenLate` because the bot saw the failure late
 *   nearest        the least time between two inputs, in ms
 *   rest, restAt   rule 2: the least time, in ms, from the hero coming down
 *                  to the next input being due (the middle of its window,
 *                  or, for an input that can wait past the window scan,
 *                  `tight` before the last moment it still works), outside
 *                  the rhythmic rows the level marks; and its x
 *   rushed         how many inputs were due sooner than `rest` after a landing
 *   unfixed        failures the bot found no clean way past (0 on a fair level)
 *   unsure         inputs made on trust: the search could not prove that they
 *                  lead anywhere (they count as tight, with a window of 0)
 *   cut            searches that ran out of budget and were cut short
 *   unfaithful     "" or what the Witness found: copies of the game that do
 *                  not behave like it, a real game that looking ahead
 *                  changed, or a game that does not play the same way twice.
 *                  Nothing else in the result means much if this is set.
 *   desync         times the hero was not where the look-ahead put him (the
 *                  plan is then made afresh; this is not a test of the copies)
 *   retakes        inputs taken back because they led nowhere
 * Inputs the bot makes although nothing forces them (lever whistles) count
 * as inputs, but not towards minWindow, tight or unsure.
 * Returns { error: "timeout", x, log } if the run did not end.
 */
export async function runBot(spec, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const def = typeof spec === "string" ? levelDef(spec) : spec;
  const zone = opts.zone ? ZONES.find((z) => z.id === opts.zone) : undefined;
  let res = null;
  let offset = o.musicOffset;
  if (offset === undefined) {
    const probe = newGame(def, zone, null);
    offset = (o.phase || 0) * ((probe.beatsPerBar * 60) / probe.bpm);
  }
  const g = newGame(def, zone, (r) => (res = r), offset);
  const t0 = performance.now();
  const w0 = work;
  const bot = new Planner(g, o);
  const witness = o.verify ? new Witness(bot) : null;
  while (!res && bot.time < o.maxTime) {
    bot.step();
    if (witness) witness.step();
  }
  const log = bot.log.join(" ");
  if (!res) return { error: "timeout", x: Math.round(g.hero.x), log, trace: bot.trace };
  if (witness) witness.again(def, zone, res);

  // Fairness: the narrowest timing window among the inputs the run needed.
  const inputs = bot.inputs;
  const counted = inputs.filter((i) => i.kind !== "release");
  const tightMs = o.tight * 1000;
  let minWindow = null;
  let minWindowAt = null;
  let nearest = null;
  const count = { tight: 0, cramped: 0, seenLate: 0, unsure: 0 };
  const kinds = {};
  for (const i of inputs) {
    if (i.kind !== "release") kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
    if (i.after !== undefined && (nearest === null || i.after < nearest)) nearest = i.after;
    if (i.early === undefined) continue;
    i.window = i.early + i.late;
    if (i.optional) continue;
    if (minWindow === null || i.window < minWindow) {
      minWindow = i.window;
      minWindowAt = i.x;
    }
    if (i.unsure) count.unsure++;
    if (i.window < tightMs) {
      count.tight++;
      if (i.limit === "input") count.cramped++;
      if (i.limit === "now") count.seenLate++;
    }
  }
  // Rule 2: after he comes down he runs clear for at least o.rest seconds
  // before the next input is due, except inside a rhythmic row (the level
  // marks those). An input is due at the middle of its window; if its window
  // reaches past the scan on either side (it can be made over a long time:
  // whistles mostly), at the last moment that still leaves the least fair
  // window (o.tight) of it.
  // The plan's spacing table (its section 0.7) says how this goes for the
  // other inputs: a slide's window must stay open `rest` after the landing
  // (it is due at its end), and a whistle needs only WHISTLE_REST; a dive
  // comes in the air, after the jump it ends.
  const rows = g.level.rows ?? [];
  const capMs = ms(steps(o.windowCap));
  let rest = null;
  let restAt = null;
  let restW = null;
  let restWAt = null;
  let rushed = 0;
  for (const i of counted) {
    if (i.optional || i.unsure || i.rest === undefined || i.early === undefined) continue;
    if (i.kind === "dive" || i.kind === "drop") continue;
    if (rows.some(([a, b]) => i.x >= a && i.x <= b)) {
      i.row = true;
      continue;
    }
    if (i.kind === "slide") i.due = i.rest + (i.late < capMs ? i.late : (i.far ?? i.late));
    else i.due = i.early < capMs && i.late < capMs ? i.rest : i.rest + (i.far ?? i.late) - tightMs;
    if (i.kind === "whistle") {
      if (restW === null || i.due < restW) {
        restW = i.due;
        restWAt = i.x;
      }
      if (i.due < WHISTLE_REST * 1000) rushed++;
      continue;
    }
    if (rest === null || i.due < rest) {
      rest = i.due;
      restAt = i.x;
    }
    if (i.due < o.rest * 1000) rushed++;
  }
  const out = {
    won: res.won,
    stars: res.stars,
    notes: `${res.collected}/${res.par ?? res.totalNotes}+${res.bonus}`,
    reel: res.reel,
    ft: res.distanceFt,
    time: res.timeSec,
    meter: Math.round(g.meter),
    peak: typeof g.meterPeak === "number" ? Math.round(g.meterPeak) : undefined,
    log,
    minWindow,
    minWindowAt,
    ...count,
    nearest,
    rest,
    restAt,
    restW,
    restWAt,
    rushed,
    inputs: counted.length,
    apm: res.timeSec ? Math.round((counted.length / res.timeSec) * 600) / 10 : 0,
    falls: g.falls,
    hits: g.hits,
    kinds,
    unfixed: bot.stats.unfixed,
    cut: bot.stats.cut,
    unfaithful: witness ? witness.problem : "",
    desync: bot.stats.desync,
    retakes: bot.stats.retakes,
    searches: bot.stats.searches,
    work: work - w0,
    ms: Math.round(performance.now() - t0),
  };
  for (const k of ["bonks", "oops", "stomps", "slides", "dives", "styleEvents", "encoresTaken", "encoresOffered", "bounces", "pins"]) if (typeof g[k] === "number") out[k] = g[k];
  out.mode = o.mode;
  out.musicOffset = +offset.toFixed(4);
  // Notes against par; the share of par taken (at most 1).
  out.collected = res.collected;
  out.par = res.par ?? res.totalNotes;
  out.share = out.par ? Math.round((Math.min(res.collected, out.par) / out.par) * 1000) / 1000 : 1;
  // The greedy pass's targets: the reel, if the level has one, and 90% of
  // par less the par notes on the branches it does not pick.
  const offPick = g.level.notes.filter((n) => n.offPick && !n.alt).length;
  out.target = Math.ceil(0.9 * (out.par - offPick));
  out.hasReel = (g.level.reels ?? []).length > 0;
  const goals = goalChecks(g.level);
  out.goals = { wanted: goals.length, missed: bot.missed };
  // When style events came, and the cards shown (power tips too): the
  // level check's static checks read them.
  out.styleAt = bot.styleAt;
  out.cards = bot.cards;
  out.chunks = (g.level.chunks ?? []).map((c, k) => ({ name: c.name, d: c.d, act: c.act, t: bot.chunkAt[k] ?? null, x0: c.x0, firstInputAt: c.firstInputAt, card: c.card }));
  out.timeline = strip(bot, inputs);
  // The different kinds of input the run used: tap, hold (a held jump or
  // glide), whistle, slide, dive (or a drop from a hook), hook (hold on a hook).
  const KIND = { tap: "tap", hold: "hold", glide: "hold", whistle: "whistle", slide: "slide", dive: "dive", drop: "dive", hook: "hook" };
  out.kindCount = new Set(Object.keys(kinds).map((k) => KIND[k]).filter(Boolean)).size;
  if (opts.detail) out.detail = inputs;
  if (opts.trace) out.trace = bot.trace;
  if (o.pin) out.pin = pinTest(def, zone, offset, bot.real.tape, inputs);
  return out;
}

// The rhythm strip: one character for every quarter second of the run,
// the one that matters most of what happened in it: ! a hit, bonk or fall,
// w whistle, s slide, d dive (or a drop from a hook), h on a hook, J a held
// jump (or glide), j a tap, b a bounce or stomp, n notes only, . nothing.
const STRIP = ".nbjJhdsw!";
function strip(bot, inputs) {
  const slot = steps(0.25);
  const n = bot.real.n;
  const best = new Uint8Array(Math.ceil(n / slot) + 1);
  const put = (step, ch) => {
    const k = Math.floor((step - 1) / slot);
    const v = STRIP.indexOf(ch);
    if (v > best[k]) best[k] = v;
  };
  for (let i = 0; i < bot.marks.length; i += 2) put(bot.marks[i], bot.marks[i + 1]);
  const CH = { tap: "j", hold: "J", glide: "J", hook: "h", whistle: "w", slide: "s", dive: "d", drop: "d" };
  for (const i of inputs) if (CH[i.kind]) put(i.n, CH[i.kind]);
  return Array.from(best.subarray(0, Math.ceil(n / slot)), (v) => STRIP[v]).join("");
}

// The pin test (E19): every jump press of the run made with a spring or a
// wall (a solid face higher than his feet) less than `reach` s of running
// ahead is made again 0.15, 0.25 and 0.35 s early, held as long, on a copy
// of the game as it was then, with no input after it. No such run may stay
// pinned: pushed against a wall on his feet longer than the game's own
// pin-fall (CONFIG.pinFallTime, E23: a climb along the face in the air holds
// that count, getting past resets it) and a little, blocked at all for
// longer than that and the longest flight, or standing still on the ground
// for STILL s. Returns { tried, falls (pins the game turned into a fall),
// stuck: [{ x, early, why }] }.
const PIN_SHIFTS = [0.15, 0.25, 0.35];
const PIN_REACH = 0.6;
const PIN_RUN = 3;
const STILL = 1.5;
const PIN_FLIGHT = 1.4; // s: longer than any one flight up a wall's face and back down (a held spring bounce is 1.03)
function pinTest(def, zone, offset, tape, inputs) {
  const out = { tried: 0, falls: 0, stuck: [] };
  const g = newGame(def, zone, () => {}, offset);
  const plat = g.level.platforms;
  const ahead = (i) => {
    const far = i.x + Math.max(i.v, 100) * PIN_REACH;
    return plat.some((p) => p.x > i.x && p.x < far && (p.type === "spring" || (p.type !== "shelf" && p.type !== "sand" && p.type !== "balloon" && p.y < i.y - 10)));
  };
  // Step -> the presses to be tried from there: { hold (steps), x, early (s) }.
  const at = new Map();
  for (const i of inputs) {
    if (i.kind !== "tap" && i.kind !== "hold" && i.kind !== "glide") continue;
    if (!i.ground || !ahead(i)) continue;
    let hold = 0;
    while (i.n - 1 + hold < tape.held.length && tape.held[i.n - 1 + hold] === 1) hold++;
    for (const early of PIN_SHIFTS) {
      const n = i.n - steps(early);
      if (n < 1) continue;
      if (!at.has(n)) at.set(n, []);
      at.get(n).push({ hold, x: i.x, early });
    }
  }
  const calls = tape.calls;
  for (let n = 1, c = 0; n <= tape.held.length && at.size; n++) {
    // The game as it is just before step n: try the presses moved here.
    for (const t of at.get(n) ?? NONE) {
      out.tried++;
      const why = pinRun(cloneGame(g), t.hold);
      if (why === "fell") out.falls++;
      else if (why) out.stuck.push({ x: t.x, early: t.early, why });
    }
    at.delete(n);
    for (; c < calls.length && calls[c] === n; c += 2) g[calls[c + 1]]();
    g.step(DT, tape.held[n - 1] === 1);
    if (g.state !== "play") break;
  }
  return out;
}

// One run of the pin test: press now, hold `hold` steps, then nothing.
// Returns "" if he gets on, "fell" if the game's pin-fall put him back, or
// why he stayed pinned.
function pinRun(g, hold) {
  const pins = g.pins ?? 0;
  const falls = g.falls ?? 0;
  g.press();
  let pushed = 0; // steps pushed against a wall on his feet, the game's way (see game.step)
  let blocked = 0; // steps blocked at all, in the air too
  let still = 0;
  const pin = CONFIG.pinFallTime ?? 0.8;
  for (let k = 0; k < steps(PIN_RUN); k++) {
    const x = g.hero.x;
    g.step(DT, k < hold);
    if (g.state !== "play") return "";
    const h = g.hero;
    if ((g.pins ?? 0) > pins) return "fell";
    if ((g.falls ?? 0) > falls) return "";
    const on = h.blocked && h.state === "run";
    blocked = on ? blocked + 1 : 0;
    pushed = !on ? 0 : h.ground ? pushed + 1 : pushed;
    still = h.ground && h.state === "run" && Math.abs(h.x - x) < 0.5 ? still + 1 : 0;
    if (pushed > steps(pin + 0.2) || blocked > steps(pin + PIN_FLIGHT)) return "blocked";
    if (still > steps(STILL)) return "still";
  }
  return "";
}
