// Loads level data (hand-placed objects or a chunk list) and spawns entities.
import { CONFIG } from "./config.js";
import { Dock } from "./entities/dock.js";
import { Crate } from "./entities/crate.js";
import { Barrel } from "./entities/barrel.js";
import { Raft } from "./entities/raft.js";
import { Critter } from "./entities/critter.js";
import { Note } from "./entities/note.js";
import { Deco } from "./entities/deco.js";
import { Spring, Crumble, BeatPlatform, Lift, Balloon, Hook, Power, Reel, Switch, Ghost, Shelf, Bar, Shallows, Sand } from "./entities/mechanics.js";
import { buildFromChunks, smoothstep } from "./levels/chunks.js";
import { respawnRoom } from "./physics.js";
import { rng } from "./art/ink.js";

const PLATFORMS = { dock: Dock, crate: Crate, barrel: Barrel, raft: Raft, spring: Spring, crumble: Crumble, beat: BeatPlatform, lift: Lift, balloon: Balloon, shelf: Shelf };

// A level's run speed [start, end] in px/s: its own, else its zone's default
// (chase levels end a little faster). `zone` is the zone it plays in.
export function speedProfile(def, zone) {
  if (def.speed) return def.speed;
  const z = CONFIG.zoneSpeed[zone?.id] ?? CONFIG.zoneSpeed.river;
  return def.boss ? [z[0], z[1] + CONFIG.chaseSpeedBonus] : z;
}

// Turn a level definition into plain objects, the landing x, the speed
// breakpoints ({ x, v }: the run speed from x on), the rhythmic rows
// ([x0, x1]: stretches meant to be hopped one beat after another) and, for
// a chunk list, what each chunk built and the builder's warnings (see
// buildFromChunks). opts: { bpm, meter, speed: [start, end] }.
export function expandLevel(def, theme, opts = {}) {
  const speed = opts.speed ?? def.speed ?? CONFIG.zoneSpeed.river;
  if (def.chunks) {
    return buildFromChunks(def.chunks, rng(def.seed ?? 1), theme, { ...opts, speed });
  }
  // Hand-placed: ramp from start to end speed across the level, in steps.
  const landingX = def.landing.x;
  const breaks = [];
  const n = Math.max(2, Math.round(landingX / 1000) + 1);
  for (let i = 0; i < n; i++) {
    breaks.push({ x: (landingX * i) / (n - 1), v: speed[0] + (speed[1] - speed[0]) * smoothstep(i / (n - 1)) });
  }
  return { objects: def.objects, landingX, breaks, rows: def.rows ?? [], chunks: [], warnings: [] };
}

// A loaded level: lists of entities plus the run-speed profile.
export class Level {
  // Run speed at x: the speed of the chunk x is in, blended linearly over
  // the last speed.blend px before each chunk starts (the end of the safe
  // ledge every chunk starts after), so a chunk is crossed at its own speed.
  speedAt(x) {
    const { xs, vs, blend } = this.speed;
    // The chunk x is in: the last breakpoint at or before x.
    let lo = 0;
    let hi = xs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid - 1;
    }
    const next = lo + 1;
    if (next >= xs.length) return vs[lo];
    // Over its last `blend` px, blend into the next chunk's speed.
    const x1 = xs[next];
    const x0 = Math.max(xs[lo], x1 - blend);
    if (x <= x0 || x1 <= x0) return vs[lo];
    return vs[lo] + ((vs[next] - vs[lo]) * (x - x0)) / (x1 - x0);
  }
}

export function loadLevel(def, theme, opts = {}) {
  const { objects, landingX, breaks, rows, chunks, warnings } = expandLevel(def, theme, opts);
  const level = Object.assign(new Level(), {
    id: def.id,
    name: def.name,
    boss: !!def.boss,
    landing: { x: landingX },
    pxPerFt: CONFIG.pxPerFt,
    lengthFt: Math.round(landingX / CONFIG.pxPerFt),
    // Never changes during a run (frozen, so copies of the game share it).
    speed: Object.freeze({
      xs: Object.freeze(breaks.map((b) => b.x)),
      vs: Object.freeze(breaks.map((b) => b.v)),
      blend: CONFIG.speedBlend,
    }),
    // Rhythmic rows, for tools/level-check.html (frozen too).
    rows: Object.freeze(rows.map((r) => Object.freeze([r[0], r[1]]))),
    // What each chunk built and the builder's pit warnings, for the level
    // check (frozen too; the game ignores them).
    chunks: deepFreeze(chunks ?? []),
    warnings: deepFreeze(warnings ?? []),
    platforms: [],
    critters: [],
    notes: [],
    hints: [],
    decos: [],
    hooks: [],
    powers: [],
    reels: [],
    switches: [],
    bars: [], // low hanging bars to slide under ({ x, w, y, top }: y is the bottom edge, top what it hangs from)
    shallows: [], // shallow water ({ x, w, y }: y is the water line), each over a Sand platform
    goals: [], // goal markers for the level check's greedy pass (never drawn, the game ignores them)
  });
  const crates = []; // [crate, its level data]
  const safes = []; // stretches marked as respawn ledges: [x0, x1]
  const hung = []; // bars placed with no y: they hang barClearance over the floor under them
  const chords = new Map(); // prize chord key -> index
  const chordSize = [];
  const note = (o, x = o.x, y = o.y) => {
    const n = new Note({ ...o, x, y });
    n.alt = !!o.alt; // the safe branch of a fork: counts as collected, not in par
    n.prize = !!o.prize; // a prize-chord note
    if (o.offPick) n.offPick = true; // on a branch the level check's greedy pass does not take
    if (n.prize) {
      const key = o.chord ?? `x${x}`;
      if (!chords.has(key)) {
        chords.set(key, chords.size);
        chordSize.push(0);
      }
      n.chord = chords.get(key);
      chordSize[n.chord]++;
    }
    level.notes.push(n);
  };
  for (const o of objects) {
    if (PLATFORMS[o.type]) {
      const p = new PLATFORMS[o.type](o);
      level.platforms.push(p);
      if (o.type === "crate" && o.legs) crates.push([p, o]);
    } else if (o.type === "bar") {
      const b = new Bar(o);
      level.bars.push(b);
      if (o.y === undefined) hung.push(b);
    } else if (o.type === "shallows") {
      level.shallows.push(new Shallows(o));
      level.platforms.push(new Sand(o));
    } else if (o.type === "goal") {
      level.goals.push(Object.freeze({ ...o }));
    } else if (o.type === "safe") {
      safes.push([o.x, o.x + o.w]);
    } else if (o.type === "critter") {
      level.critters.push(new Critter(o));
    } else if (o.type === "ghost") {
      level.critters.push(new Ghost(o));
    } else if (o.type === "hook") {
      level.hooks.push(new Hook(o));
    } else if (o.type === "power") {
      level.powers.push(new Power(o));
    } else if (o.type === "reel") {
      level.reels.push(new Reel(o));
    } else if (o.type === "switch") {
      level.switches.push(new Switch(o));
    } else if (o.type === "deco") {
      level.decos.push(new Deco(o));
    } else if (o.type === "note") {
      note(o);
    } else if (o.type === "notes") {
      // A row or an arc of notes (h is the arc height above y).
      const n = o.count ?? 3;
      for (let i = 0; i < n; i++) {
        const u = n === 1 ? 0.5 : i / (n - 1);
        note({ alt: o.alt, offPick: o.offPick }, o.x + u * o.w, o.y - (o.h ?? 0) * 4 * u * (1 - u));
      }
    } else if (o.type === "hint") {
      level.hints.push({ x: o.x, text: o.text, desktop: o.desktop ?? o.text, teach: o.teach ?? null, shown: false });
    }
  }
  // Notes that count toward the note star: all but the alt ones.
  level.par = level.notes.filter((n) => !n.alt).length;
  level.chordSize = Object.freeze(chordSize);
  level.encores = chordSize.length;
  // What the pieces need to know about the floor under them.
  const docks = level.platforms.filter((p) => p.type === "dock");
  for (const b of hung) b.y = floorTop(docks, b.x, b.x + b.w, -Infinity, LEDGE) - CONFIG.barClearance;
  // A bar under a shelf (or another fixed solid) that spans it hangs from its
  // underside: a hero up there runs over it. Others hang from above the screen.
  const fixed = level.platforms.filter((p) => HANGERS.has(p.type) && p.solid);
  for (const b of level.bars) {
    if (b.top !== null) continue;
    for (const p of fixed) {
      const under = p.y + p.h;
      if (p.x <= b.x && p.x + p.w >= b.x + b.w && under <= b.y && (b.top === null || under > b.top)) b.top = under;
    }
  }
  for (const s of level.switches) s.raised = floorTop(docks, s.x, s.x, s.y, Infinity) - s.y >= CONFIG.leverRaised;
  // Respawn ledges marked by the builder (b.safe): the docks, crates and
  // shelves whose top lies along one are safe.
  for (const [x0, x1] of safes) {
    for (const p of level.platforms) {
      if ((p.type === "dock" || p.type === "crate" || p.type === "shelf") && p.x < x1 && p.x + p.w > x0) p.safe = true;
    }
  }
  // A respawn point gives the whole run-in (E9): a ledge with no room for
  // respawnInset + respawnLead x its run speed is none, dock, crate or
  // shelf alike (a fall respawns him on the last ledge that has the room).
  for (const p of level.platforms) {
    if (p.safe && p.w < respawnRoom(Math.max(level.speedAt(p.x), level.speedAt(p.x + p.w)))) p.safe = false;
  }
  for (const [p, o] of crates) {
    p.legs = true; // a raised block: the box is solid, its legs leave a crawl space under it
    p.footY = o.footY ?? floorTop(docks, p.x, p.x + p.w, o.y, o.y);
  }
  const solids = level.platforms.filter((p) => p.type !== "balloon" && p.type !== "spring");
  const H = CONFIG.ghostHeights;
  for (const c of level.critters) {
    if (c.type !== "ghost") continue;
    c.floorY = floorTop(solids, c.x0, c.x0, c.y0, CONFIG.waterY);
    const up = c.floorY - c.y0;
    c.heightClass = Object.keys(H).reduce((a, k) => (Math.abs(H[k] - up) < Math.abs(H[a] - up) ? k : a));
  }
  // Draw order: docks behind crates; moving things on top.
  const order = { sand: 0, dock: 0, crumble: 0, shelf: 1, lift: 1, raft: 1, beat: 1, barrel: 2, crate: 3, spring: 4, balloon: 4 };
  level.platforms.sort((a, b) => (order[a.type] ?? 4) - (order[b.type] ?? 4));
  return level;
}

const LEDGE = 520; // the usual floor top
const HANGERS = new Set(["shelf", "crate", "dock"]); // what a bar can hang from (things that never move)

function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

// The highest top among `list` that overlaps [x0, x1] and lies at or below
// y = from (`none` if there is none).
function floorTop(list, x0, x1, from, none) {
  let top = Infinity;
  for (const p of list) if (p.x <= x1 && p.x + p.w >= x0 && p.y >= from && p.y < top) top = p.y;
  return top === Infinity ? none : top;
}
