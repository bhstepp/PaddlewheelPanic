// Saved progress: per-level bests and film reels, daily matinee results,
// ghost replays and settings, all persisted through the platform adapter.
import { platform } from "./platform.js";

const PROGRESS = "progress.v2";
const SETTINGS = "settings.v1";
// Ghost runs are only good for the levels they were recorded on: bump this
// whenever the courses or the run speed change, so stale ghosts are ignored.
const GHOSTS = "ghost.v2";

let progress = { levels: {}, daily: {} };
let settings = { muted: false, filter: "standard", sfx: true };

export async function initStorage() {
  progress = { ...progress, ...((await platform.load(PROGRESS)) ?? {}) };
  settings = { ...settings, ...((await platform.load(SETTINGS)) ?? {}) };
  // Carry the original demo's best result over to the first level.
  if (!progress.levels["1-1"]) {
    const old = await platform.loadBest();
    if (old && old.stars) progress.levels["1-1"] = { done: true, stars: old.stars, notes: old.notes, timeSec: old.timeSec, reel: false };
  }
}

function persist() {
  platform.save(PROGRESS, progress);
}

export function levelRecord(id) {
  return progress.levels[id] ?? null;
}

export function isDone(id) {
  return !!progress.levels[id]?.done;
}

// A record's score: notes collected plus the style bonus (records from
// before the score was kept on its own have only `notes`, which held it).
export function scoreOf(rec) {
  return rec?.score ?? rec?.notes ?? 0;
}

// result = { won, stars, score, notes, timeSec, reel } (score: notes plus
// style bonus; notes: the notes collected). A best is ranked by stars, then
// score, then time. Returns true when this run set a new best for the level.
export function recordLevel(id, result) {
  const prev = progress.levels[id];
  const rec = prev ? { ...prev } : { done: false, stars: 0, score: 0, notes: 0, timeSec: 0, reel: false };
  if (result.reel) rec.reel = true;
  let better = false;
  if (result.won) {
    const had = scoreOf(rec);
    better =
      !prev?.done ||
      result.stars > rec.stars ||
      (result.stars === rec.stars && result.score > had) ||
      (result.stars === rec.stars && result.score === had && result.timeSec < rec.timeSec);
    rec.done = true;
    if (better) Object.assign(rec, { stars: result.stars, score: result.score, notes: result.notes, timeSec: result.timeSec });
  }
  progress.levels[id] = rec;
  persist();
  return better;
}

export function totalStars() {
  return Object.values(progress.levels).reduce((a, r) => a + (r.stars || 0), 0);
}

export function totalReels() {
  return Object.values(progress.levels).filter((r) => r.reel).length;
}

export function hasReel(id) {
  return !!progress.levels[id]?.reel;
}

// Daily matinee: one best score per calendar day.
export function dailyRecord(date) {
  return progress.daily[date] ?? null;
}

// run = { score, notes, timeSec, won, stars }: ranked by score, then time.
export function recordDaily(date, run) {
  const prev = progress.daily[date];
  const better = !prev || run.score > scoreOf(prev) || (run.score === scoreOf(prev) && run.timeSec < prev.timeSec);
  if (better) {
    // Keep only the last two weeks of daily results.
    const keys = Object.keys(progress.daily).sort();
    while (keys.length > 14) delete progress.daily[keys.shift()];
    progress.daily[date] = { score: run.score, notes: run.notes, timeSec: run.timeSec, won: run.won, stars: run.stars ?? 0 };
    persist();
  }
  return better;
}

// Ghost replays are stored separately so progress writes stay small.
export async function loadGhost(key) {
  return platform.load(`${GHOSTS}.${key}`);
}

export function saveGhost(key, ghost) {
  platform.save(`${GHOSTS}.${key}`, ghost);
}

export function getSettings() {
  return settings;
}

export function setSetting(key, value) {
  settings = { ...settings, [key]: value };
  platform.save(SETTINGS, settings);
}
