// State cloning for look-ahead simulation (used by tools/bot.js).
//
// deepClone copies arrays and plain or class objects, keeps prototypes and
// handles cycles and shared references. cloneGame turns a running Game into
// an independent copy that can be stepped on its own: it gets no-op hooks,
// effects and Captain vehicle, records no ghost, and can be cut down to the
// stretch of level around the hero so that stepping it is cheap.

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
