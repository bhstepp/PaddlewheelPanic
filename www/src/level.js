// Loads level data (hand-placed objects or a chunk list) and spawns entities.
import { CONFIG } from "./config.js";
import { Dock } from "./entities/dock.js";
import { Crate } from "./entities/crate.js";
import { Barrel } from "./entities/barrel.js";
import { Raft } from "./entities/raft.js";
import { Critter } from "./entities/critter.js";
import { Note } from "./entities/note.js";
import { Deco } from "./entities/deco.js";
import { Spring, Crumble, BeatPlatform, Lift, Balloon, Hook, Power, Reel, Switch, Ghost } from "./entities/mechanics.js";
import { buildFromChunks, smoothstep } from "./levels/chunks.js";
import { rng } from "./art/ink.js";

const PLATFORMS = { dock: Dock, crate: Crate, barrel: Barrel, raft: Raft, spring: Spring, crumble: Crumble, beat: BeatPlatform, lift: Lift, balloon: Balloon };

// A level's run speed [start, end] in px/s: its own, else its zone's default
// (chase levels end a little faster). `zone` is the zone it plays in.
export function speedProfile(def, zone) {
  if (def.speed) return def.speed;
  const z = CONFIG.zoneSpeed[zone?.id] ?? CONFIG.zoneSpeed.river;
  return def.boss ? [z[0], z[1] + CONFIG.chaseSpeedBonus] : z;
}

// Turn a level definition into plain objects, the landing x, the speed
// breakpoints ({ x, v }: the run speed from x on) and the rhythmic rows
// ([x0, x1]: stretches meant to be hopped one beat after another).
// opts: { bpm, speed: [start, end] }.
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
  return { objects: def.objects, landingX, breaks, rows: def.rows ?? [] };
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
  const { objects, landingX, breaks, rows } = expandLevel(def, theme, opts);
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
    platforms: [],
    critters: [],
    notes: [],
    hints: [],
    decos: [],
    hooks: [],
    powers: [],
    reels: [],
    switches: [],
    bars: [], // low hanging bars to slide under ({ x, w, y }: y is the bottom edge)
  });
  for (const o of objects) {
    if (PLATFORMS[o.type]) {
      level.platforms.push(new PLATFORMS[o.type](o));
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
      level.notes.push(new Note(o));
    } else if (o.type === "notes") {
      // A row or an arc of notes (h is the arc height above y).
      const n = o.count ?? 3;
      for (let i = 0; i < n; i++) {
        const u = n === 1 ? 0.5 : i / (n - 1);
        level.notes.push(new Note({ x: o.x + u * o.w, y: o.y - (o.h ?? 0) * 4 * u * (1 - u) }));
      }
    } else if (o.type === "hint") {
      level.hints.push({ x: o.x, text: o.text, desktop: o.desktop ?? o.text, shown: false });
    }
  }
  // Draw order: docks behind crates; moving things on top.
  const order = { dock: 0, crumble: 0, lift: 1, raft: 1, beat: 1, barrel: 2, crate: 3, spring: 4, balloon: 4 };
  level.platforms.sort((a, b) => (order[a.type] ?? 4) - (order[b.type] ?? 4));
  return level;
}
