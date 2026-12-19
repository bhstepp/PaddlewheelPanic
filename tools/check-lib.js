// What tools/level-check.html and tools/chunk-bench.html share: playing bot
// runs in background workers, the rules a run must keep to pass (E19 in the
// campaign plan), and the static checks.
import { CONFIG } from "../www/src/config.js";

// ---------------------------------------------------------------- playing

/**
 * Play jobs ({ spec, opts, done(result) }, see runBot) in up to `wanted`
 * background workers (none: on the page), calling show() after each. Resolves
 * with the number of workers used.
 */
export async function play(jobs, wanted, show) {
  const workers = [];
  for (let i = 0; i < Math.min(wanted, jobs.length) && typeof Worker === "function"; i++) {
    try {
      workers.push(new Worker(new URL("./bot-worker.js", import.meta.url), { type: "module" }));
    } catch {
      break;
    }
  }
  let playHere = null;
  const here = async (job) => {
    playHere ??= import("./bot.js");
    const { runBot } = await playHere;
    await new Promise((r) => setTimeout(r)); // let the page show what is done so far
    try {
      return await runBot(job.spec, job.opts);
    } catch (err) {
      return { error: String((err && err.stack) || err) };
    }
  };
  let next = 0;
  const feed = async (worker) => {
    // Each worker (or, without workers, the page) takes the next job until none are left.
    while (next < jobs.length) {
      const job = jobs[next++];
      let r = null;
      if (worker && !worker.dead) {
        r = await new Promise((resolve) => {
          worker.onmessage = (e) => resolve(e.data.error ? { error: e.data.error } : e.data.result);
          worker.onerror = (e) => {
            e.preventDefault();
            worker.dead = true;
            resolve(null);
          };
          worker.postMessage({ spec: job.spec, opts: job.opts });
        });
      }
      job.done(r ?? (await here(job)));
      show();
    }
    if (worker) worker.terminate();
  };
  await Promise.all(workers.length ? workers.map((w) => feed(w)) : [feed(null)]);
  return workers.length;
}

// ---------------------------------------------------------------- pass rules

export const plural = (n, word, words = `${word}s`) => `${n} ${n === 1 ? word : words}`;

// The zone a course is in, 0-4 (level "3-2": 2; a daily: its zone).
export function zoneIndex(name, zoneId = null, zones = []) {
  if (zoneId) return Math.max(0, zones.findIndex((z) => z.id === zoneId));
  const m = /^(\d)-/.exec(name);
  return m ? Number(m[1]) - 1 : 0;
}

// The greedy pass's least window (E19): 130 ms in zones 1-2, 110 ms in 3-5.
export const greedyGate = (zi) => (zi <= 1 ? 130 : 110);

// Why a safe-pass run fails the gate ([] if it passes): slips, failures
// with no clean way past, a window under `gate` ms, inputs due too soon
// after a landing.
export function safeTrouble(r, gate, restMs) {
  const why = [];
  const slips = r.falls + r.hits + (r.bonks ?? 0);
  if (slips) why.push(plural(slips, "fall, hit or bonk", "falls, hits and bonks"));
  if (r.unfixed) why.push(`${r.unfixed} with no clean way through`);
  if (r.minWindow !== null && r.minWindow < gate) why.push(`an input with ${r.minWindow} ms at x=${r.minWindowAt}, under the gate of ${gate} ms`);
  if (r.rushed) why.push(`${plural(r.rushed, "input")} due less than ${restMs} ms after a landing`);
  return why;
}

// Why a greedy-pass run fails (E19; [] if it passes): it must win with no
// slip or practice touch, take every goal it wants and the reel (if there
// is one), collect its note target and keep every window at the zone's
// greedy gate.
export function greedyTrouble(r, zi) {
  const why = [];
  if (!r.won) return [`lost after ${r.ft} ft`];
  const slips = r.falls + r.hits + (r.bonks ?? 0) + (r.oops ?? 0);
  if (slips) why.push(plural(slips, "slip"));
  if (r.goals && r.goals.missed.length) why.push(`missed ${plural(r.goals.missed.length, "goal")} at x=${r.goals.missed.join(",")}`);
  else if (r.unfixed) why.push(`${r.unfixed} with no clean way through`);
  if (r.hasReel && !r.reel) why.push("no reel");
  if (r.collected < r.target) why.push(`${r.collected} notes, under the target of ${r.target}`);
  const gate = greedyGate(zi);
  if (r.minWindow !== null && r.minWindow < gate) why.push(`an input with ${r.minWindow} ms at x=${r.minWindowAt}, under ${gate} ms`);
  return why;
}

// Adds the greedy-pass job for one phase of a course to `jobs` (see play).
// A run that fails the pass's rule is played once more with the bot's
// `rich: false`: inputs stay where the search put them instead of moving
// within their windows to take more notes (richest() can take one more note
// by going a little later and leave the input after it tight). If that run
// passes, it counts, marked retry: true; if not, the first one stands.
// put(result) stores a run.
export function greedyJob(jobs, spec, opts, zi, put) {
  jobs.push({
    spec,
    opts,
    done: (r) => {
      put(r);
      if (!r || r.error || !greedyTrouble(r, zi).length) return;
      jobs.push({
        spec,
        opts: { ...opts, rich: false },
        done: (r2) => {
          if (r2 && !r2.error && !greedyTrouble(r2, zi).length) put({ ...r2, retry: true });
        },
      });
    },
  });
}

// ---------------------------------------------------------------- static checks

// The campaign plan's core pieces (its sections 2.2-2.3): none in more than
// CORE_CAP levels. Each zone's own pieces (2.7): act 4 opens with one.
export const CORE = ["stompRow", "slideBars", "jumpSlide", "highRoad", "stairs", "shelfHop", "overUnder", "ghostGauntlet", "crateSteps", "crateStack", "critterDock", "critterCrate"];
export const CORE_CAP = 10;
export const ZONE_PIECES = {
  river: ["barrelRun", "raftHop", "barrelBridge", "raftDive", "paddlewheelRag"],
  mountains: ["hookSwing", "hookChain", "crumbleRun", "liftHop", "hookShelf", "crumbleClimb", "liftBar", "hoedownSwing"],
  haunted: ["ghostHall", "chandelierRun", "trapdoorWaltz", "ballroomWaltz"],
  studio: ["beatSteps", "springWall", "springRow", "blotAlley", "springShelf", "twoStepRoutine"],
  park: ["balloonHop", "balloonLadder", "calliopeBalloons", "grandMedley"],
};
const FRAME = new Set(["start", "landing", "hint"]);

// The plan's spacing table (its section 0.7), on consecutive required
// inputs of a run (r.detail): [what came first, then, least ms, ...].
const FLICK = new Set(["slide", "dive", "drop"]);
const PRESS = new Set(["tap", "hold", "glide", "hook"]);
function spacing(detail) {
  const out = [];
  const list = detail.filter((i) => i.kind !== "release" && !i.optional);
  for (let k = 1; k < list.length; k++) {
    const a = list[k - 1];
    const b = list[k];
    const dt = b.after;
    if (dt === undefined) continue;
    const say = (rule, least, got = dt) => got < least && out.push(`${rule} ${got} ms (${least}) at x=${b.x}`);
    if (FLICK.has(a.kind) && PRESS.has(b.kind)) say(`${a.kind} -> ${b.kind}`, 350);
    if ((a.kind === "tap" || a.kind === "hold") && b.kind === "whistle") say(`${a.kind} -> whistle`, 300);
    if ((a.kind === "whistle" && FLICK.has(b.kind)) || (FLICK.has(a.kind) && b.kind === "whistle")) say(`${a.kind} -> ${b.kind}`, 500);
    if (a.kind === "hook" && a.left !== undefined) say("hook release -> next input", 350, Math.round((b.n - a.left) * CONFIG.step * 1000));
    if (b.kind === "dive" && (a.kind === "tap" || a.kind === "hold" || a.kind === "glide") && b.rest === undefined) {
      say("jump -> dive", 250);
      if (b.vy < 0) out.push(`dive before the apex at x=${b.x}`);
    }
  }
  return out;
}

// Full solids (not shelves, not crates on legs, not breakable) whose top
// stands more than `most` px above the ground in front of their face.
function tallWalls(level, most = 200) {
  const solid = level.platforms.filter((p) => p.solid === "full" && !p.legs && !p.breakable);
  const out = [];
  for (const p of solid) {
    const x = p.x - 4;
    const under = solid.filter((q) => q !== p && q.x <= x && q.x + q.w >= x);
    if (!under.length) continue; // water in front of it
    const ground = Math.min(...under.map((q) => q.y));
    let top = p.y;
    for (let again = true; again; ) {
      again = false;
      for (const q of solid) {
        if (q.y < top && q.y + q.h >= top - 2 && q.x <= p.x + 2 && q.x + q.w > p.x) {
          top = q.y;
          again = true;
        }
      }
    }
    if (ground - top > most) out.push(`x=${Math.round(p.x)} (${Math.round(ground - top)} px)`);
  }
  return [...new Set(out)];
}

const words = (t) => String(t ?? "").trim().split(/\s+/).filter(Boolean).length;

/**
 * The static checks of E19 for one course, as a list of findings ([] if
 * none): `level` the loaded level, `def` its definition, `zone` its zone id,
 * `safe` and `greedy` runs of it (with detail; greedy may be null), `uses`
 * the number of levels each chunk is used in (for the core cap).
 */
export function staticChecks({ name, level, def, zone, safe, greedy, uses }) {
  const out = [];
  if (safe && safe.detail) for (const s of spacing(safe.detail)) out.push(`spacing: ${s}`);
  const beacons = (greedy ?? safe)?.styleAt ?? [];
  let gap = 0;
  let gapAt = null;
  for (let k = 1; k < beacons.length; k++) {
    if (beacons[k][0] - beacons[k - 1][0] > gap) {
      gap = beacons[k][0] - beacons[k - 1][0];
      gapAt = beacons[k - 1][1];
    }
  }
  if (gap > 4) out.push(`style beacons ${gap.toFixed(1)} s apart after x=${gapAt} on the ${greedy ? "greedy" : "safe"} line (4 s)`);
  for (const h of level.hints ?? []) {
    for (const t of new Set([h.text, h.desktop ?? h.text])) if (words(t) > 6) out.push(`card "${t}": ${words(t)} words (6)`);
  }
  const cards = safe?.cards ?? [];
  for (let k = 1; k < cards.length; k++) {
    const dt = cards[k].t - cards[k - 1].t;
    if (dt < 5) out.push(`cards ${dt.toFixed(1)} s apart: "${cards[k - 1].text}", "${cards[k].text}" (5 s)`);
  }
  for (const c of level.chunks ?? []) {
    if (c.card && !c.card.fixed && c.card.lead !== null && c.card.lead < 1.2) out.push(`card "${c.card.text}" ${c.card.lead} s before ${c.name}'s first input (1.2 s)`);
  }
  for (const w of level.warnings ?? []) out.push(`pit at x=${w.x}-${w.x1}: ${w.sec} s past a safe ledge (2.5 s), in ${w.chunk}`);
  for (const w of tallWalls(level)) out.push(`full solid over 200 px high at ${w}`);
  const list = (def.chunks ?? []).map(([n]) => n).filter((n) => !FRAME.has(n));
  if (def.chunks) {
    if (list.length < 18 || list.length > 26) out.push(`${list.length} chunks (18-26)`);
    const kinds = new Set(list).size;
    if (kinds < 6) out.push(`${kinds} kinds of chunk (6)`);
    for (let k = 1; k < list.length; k++) if (list[k] === list[k - 1]) out.push(`${list[k]} twice in a row`);
    for (const n of new Set(list)) if (CORE.includes(n) && uses && (uses.get(n) ?? 0) > CORE_CAP) out.push(`core chunk ${n} in ${uses.get(n)} levels (${CORE_CAP})`);
    const acts = def.chunks.filter(([n, , o]) => !FRAME.has(n) && o && o.act === 4);
    if (!acts.length) out.push("no act 4 marked");
    else {
      const first = acts[0][0];
      const own = ZONE_PIECES[zone] ?? [];
      if (!(name === "1-1" ? first === "highRoad" : own.includes(first))) out.push(`act 4 opens with ${first}, not one of the zone's own pieces`);
    }
  }
  return out;
}
