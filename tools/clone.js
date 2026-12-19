// State cloning for look-ahead simulation (used by tools/bot.js).
//
// deepClone copies arrays and plain or class objects, keeps prototypes and
// handles cycles and shared references. cloneGame turns a running Game into
// an independent copy that can be stepped on its own: it gets no-op hooks,
// effects and Captain vehicle, records no ghost, and can be cut down to the
// stretch of level around the hero so that stepping it is cheap.
// fingerprints sums up the state of a game in a few numbers, to check that a
// copy is true and that playing copies leaves the original alone.

// Properties that are never copied, wherever they appear: level data and art
// that a run only reads.
const SHARED_KEYS = new Set(["def", "zone", "theme", "ghostRun"]);

// Level lists that never change how a run plays out (scenery and tutorial
// text). A culled clone leaves them empty.
const SCENERY_LISTS = new Set(["decos", "hints"]);

const OBJECT = 1;
const SHARE = 2;
const MAP = 3;
const SET = 4;
const VIEW = 5;
const DATE = 6;
const kinds = new Map(); // prototype -> one of the kinds above

function classify(v, proto) {
  let kind = SHARE; // canvases, paths, promises and other host objects are shared
  if (proto === null || proto === Object.prototype) kind = OBJECT;
  else {
    const tag = Object.prototype.toString.call(v);
    if (tag === "[object Object]") kind = OBJECT; // an instance of a class
    else if (tag === "[object Map]") kind = MAP;
    else if (tag === "[object Set]") kind = SET;
    else if (tag === "[object Date]") kind = DATE;
    else if (ArrayBuffer.isView(v) && typeof v.slice === "function") kind = VIEW;
  }
  kinds.set(proto, kind);
  return kind;
}

function copy(v, seen) {
  const hit = seen.get(v);
  if (hit !== undefined) return hit;
  if (Array.isArray(v)) {
    const n = v.length;
    const out = new Array(n);
    seen.set(v, out);
    for (let i = 0; i < n; i++) {
      const e = v[i];
      out[i] = typeof e === "object" && e !== null ? copy(e, seen) : e;
    }
    return out;
  }
  const proto = Object.getPrototypeOf(v);
  const kind = kinds.get(proto) ?? classify(v, proto);
  if (kind !== OBJECT) return copyOther(v, kind, seen);
  if (Object.isFrozen(v)) return v; // immutable: share it
  const out = Object.create(proto);
  seen.set(v, out);
  const keys = Object.keys(v);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const e = v[k];
    out[k] = typeof e === "object" && e !== null && !SHARED_KEYS.has(k) ? copy(e, seen) : e;
  }
  return out;
}

function copyOther(v, kind, seen) {
  if (kind === SHARE) return v;
  let out;
  if (kind === MAP) {
    out = new Map();
    seen.set(v, out);
    for (const [k, e] of v) out.set(typeof k === "object" && k !== null ? copy(k, seen) : k, typeof e === "object" && e !== null ? copy(e, seen) : e);
  } else if (kind === SET) {
    out = new Set();
    seen.set(v, out);
    for (const e of v) out.add(typeof e === "object" && e !== null ? copy(e, seen) : e);
  } else {
    out = kind === DATE ? new Date(v) : v.slice();
    seen.set(v, out);
  }
  return out;
}

/**
 * Deep copy of `value`. `seen` maps originals to their copies; seed it to
 * substitute something for an object wherever it is referenced.
 */
export function deepClone(value, seen = new Map()) {
  return typeof value === "object" && value !== null ? copy(value, seen) : value;
}

// ---------------------------------------------------------------- stand-ins

const noop = () => {};
const stubs = new WeakMap(); // prototype (or plain object) -> frozen object of no-op methods

// A frozen object with a do-nothing method for every method `obj` has.
function stubMethods(obj) {
  const proto = Object.getPrototypeOf(obj);
  const plain = proto === Object.prototype || proto === null;
  const key = plain ? obj : proto;
  let stub = stubs.get(key);
  if (!stub) {
    stub = {};
    for (let o = obj; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
      for (const k of Object.getOwnPropertyNames(o)) {
        if (k === "constructor" || k in stub) continue;
        const d = Object.getOwnPropertyDescriptor(o, k);
        if (typeof d.value === "function") stub[k] = noop;
      }
    }
    Object.freeze(stub);
    stubs.set(key, stub);
  }
  return stub;
}

// The Captain's vehicle only shows the chase; a clone needs none of it. The
// game still reads and writes `extra` while the hero is being caught.
function boatStub(boat) {
  const stub = Object.create(stubMethods(boat));
  stub.extra = 0;
  return stub;
}

// Stands in for the ghost recording, so a clone records nothing.
const NO_RECORD = Object.freeze({ length: 0, push: noop, slice: () => [] });

function inWindow(e, x0, x1) {
  if (typeof e !== "object" || e === null || typeof e.x !== "number") return true;
  const w = typeof e.w === "number" ? e.w : 0;
  return e.x + w >= x0 && e.x <= x1;
}

// A copy of the level that only lists what lies between x0 and x1.
function cullLevel(level, x0, x1, seen) {
  const view = Object.create(Object.getPrototypeOf(level));
  for (const k of Object.keys(level)) {
    const v = level[k];
    if (!Array.isArray(v)) view[k] = v;
    else if (SCENERY_LISTS.has(k)) view[k] = [];
    else view[k] = v.filter((e) => inWindow(e, x0, x1));
  }
  return copy(view, seen);
}

// ---------------------------------------------------------------- comparing

// What a fingerprint leaves out: level data and art, which a run only reads.
// (Kept apart from SHARED_KEYS on purpose: if state is ever shared between
// copies by mistake, the fingerprints must still see it.)
const STATIC_KEYS = new Set(["def", "zone", "theme", "ghostRun"]);

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

// A number made from everything under `v` that can change during a run:
// every number (to the last bit), string and flag, in the order they are met.
function sumOf(v, seen) {
  let h = 0x811c9dc5;
  const mix = (x) => {
    h = Math.imul(h ^ x, 16777619);
  };
  const walk = (e) => {
    const type = typeof e;
    if (type === "number") {
      f64[0] = e;
      mix(u32[0]);
      mix(u32[1]);
    } else if (type === "string") {
      mix(e.length);
      for (let i = 0; i < e.length; i++) mix(e.charCodeAt(i));
    } else if (type === "boolean") mix(e ? 1 : 2);
    else if (e === null || e === undefined) mix(3);
    else if (type === "object") {
      if (seen.has(e)) return mix(4);
      seen.add(e);
      if (Array.isArray(e)) {
        mix(e.length);
        for (let i = 0; i < e.length; i++) walk(e[i]);
        return;
      }
      const proto = Object.getPrototypeOf(e);
      const kind = kinds.get(proto) ?? classify(e, proto);
      if (kind === OBJECT) {
        const keys = Object.keys(e);
        for (let i = 0; i < keys.length; i++) if (!STATIC_KEYS.has(keys[i])) walk(e[keys[i]]);
      } else if (kind === MAP) {
        for (const [k, x] of e) {
          walk(k);
          walk(x);
        }
      } else if (kind === SET || kind === VIEW) {
        for (const x of e) walk(x);
      } else if (kind === DATE) walk(+e);
    }
  };
  walk(v);
  return h >>> 0;
}

// Parts of a game that get a fingerprint of their own (hero, level) or none
// (what a copy has stand-ins for).
const APART = new Set(["hero", "level", "hooks", "fx", "boat", "record"]);

/**
 * Fingerprints of the state of a game: a number for the hero, one for the
 * game's own fields (meter, counters, clocks...) and one for every list of
 * the level (scenery left out), as { hero, game, "level.notes", ... }.
 * Two games that have been given the same inputs must agree on all of them,
 * and so must a game and a copy just made of it. For a copy cut down to a
 * stretch of level, pass the same `cull` for both: the lists are then only
 * looked at within that stretch.
 * The bot uses this to check that its copies are true and that looking ahead
 * leaves the real game alone.
 */
export function fingerprints(game, cull = null) {
  const out = {};
  const level = game.level;
  // Not walked into: the game itself and its stand-ins, and from the hero or
  // the game's own fields the level as a whole (its lists have their own).
  const skip = () => new Set([game, level, game.hooks, game.fx, game.boat, game.record].filter((x) => typeof x === "object" && x !== null));
  out.hero = sumOf(game.hero, skip());
  const own = [];
  for (const k of Object.keys(game)) if (!APART.has(k) && !STATIC_KEYS.has(k)) own.push(game[k]);
  out.game = sumOf(own, skip());
  for (const k of Object.keys(level)) {
    if (SCENERY_LISTS.has(k) || STATIC_KEYS.has(k)) continue;
    let v = level[k];
    if (cull && Array.isArray(v)) v = v.filter((e) => inWindow(e, cull.x0, cull.x1));
    out[`level.${k}`] = sumOf(v, skip());
  }
  return out;
}

/**
 * An independent copy of a Game for simulation: no-op hooks, effects and
 * Captain vehicle, and no ghost recording.
 *
 * With `cull` = { x0, x1 } the copy only keeps the level objects that overlap
 * that stretch (and drops scenery and hints), so it is only good for as long
 * as nothing outside the stretch can matter. Objects the hero refers to
 * (the platform under him, his last safe ledge, his hook) are always kept.
 */
export function cloneGame(game, cull = null) {
  const seen = new Map();
  if (game.hooks && !Object.isFrozen(game.hooks)) seen.set(game.hooks, stubMethods(game.hooks));
  if (game.fx && !Object.isFrozen(game.fx)) seen.set(game.fx, stubMethods(game.fx));
  if (game.boat && !Object.isFrozen(Object.getPrototypeOf(game.boat))) seen.set(game.boat, boatStub(game.boat));
  if (game.record && game.record !== NO_RECORD) seen.set(game.record, NO_RECORD);
  if (cull) seen.set(game.level, cullLevel(game.level, cull.x0, cull.x1, seen));
  return copy(game, seen);
}
