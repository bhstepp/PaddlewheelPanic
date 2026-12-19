// Engine rule probes for tools/level-check.html: small scripted runs of the
// real game, each checking one rule of the campaign plan that the planning
// bot never meets on its own (it never misreads, never mistimes a swipe and
// never falls). Each probe returns { rule, ok, text }.
import { CONFIG } from "../www/src/config.js";
import { Game } from "../www/src/game.js";
import { ZONES } from "../www/src/zones/index.js";

const DT = CONFIG.step;
const HW = CONFIG.heroHalfWidth;
const HOOKS = { sfx() {}, haptic() {}, win() {}, lose() {} };
const RIVER = ZONES[0];

// A game of hand-placed objects (or a chunk list) at run speed v.
function game(level, v) {
  const g = new Game(HOOKS);
  const def = Array.isArray(level) ? { objects: level, landing: { x: 40000 } } : level;
  g.load({ id: "probe", name: "Probe", speed: [v, v], creep: 0, ...def }, { zone: RIVER });
  return g;
}

// Steps until ok(g) or `sec` have passed; true if ok(g) came true.
function until(g, ok, sec = 4, held = false, pressing = false) {
  for (let n = Math.round(sec / DT); n > 0; n--) {
    if (ok(g)) return true;
    g.step(DT, held, pressing);
  }
  return ok(g);
}

const dock = (x, w, y = 520) => ({ type: "dock", x, y, w });
const fix = (v, k = 3) => Number(v).toFixed(k);

// E3 and E4. A held jump off a dock, a dive at a range of points, so that he
// lands at every point of a short piece (a 100 px dock, a barrel, a raft)
// over water. The roll a dive lands in is not a swiped slide: it must end at
// the piece's edge like a run-off (no dive, the full coyote time), however
// young it is, and a press just past the edge must jump. A swipe during the
// roll in the last diveBuffer before the edge does dive (E4).
function diveRoll() {
  const v = 450;
  const pieces = [dock(1150, 100), { type: "barrel", x: 1150, y: 540, bob: 0 }, { type: "raft", x: 1150, y: 570, w: 170, drift: 0 }];
  const bad = [];
  let rolls = 0;
  let young = 0;
  let swipes = 0;
  for (const piece of pieces) {
    for (let diveX = 1020; diveX <= 1330; diveX += 6) {
      for (const swipe of [false, true]) {
        const g = game([dock(0, 1000), piece], v);
        const h = g.hero;
        const P = g.level.platforms.find((p) => p.type === piece.type && p.x >= 1100);
        until(g, () => h.x >= 975);
        g.press();
        until(g, () => !h.ground && h.x >= diveX, 2, true);
        if (h.ground) continue;
        g.down();
        if (!until(g, () => !!h.ground || h.state !== "run", 2)) continue;
        if (h.ground !== P || !h.sliding) continue;
        const end = P.x + P.w + HW; // he leaves it here
        const t0 = g.time;
        let swiped = false;
        let left = false;
        for (let n = 0; n < 240 && !left; n++) {
          if (swipe && !swiped && h.ground && h.x >= end - CONFIG.diveBuffer * 0.66 * v) {
            g.down();
            swiped = true;
          }
          g.step(DT, false);
          left = !h.ground;
        }
        if (!left) continue;
        const age = g.time - t0;
        const name = `${piece.type}, dive at x=${diveX}, roll ${fix(age, 2)} s old at the edge`;
        if (swipe) {
          if (!swiped) continue;
          swipes++;
          if (!h.diving) bad.push(`${name}: a swipe ${Math.round(CONFIG.diveBuffer * 660)} ms before the edge did not dive`);
          continue;
        }
        rolls++;
        if (age < 0.1) young++;
        if (h.diving) bad.push(`${name}: it dived`);
        else if (h.coyote < CONFIG.coyoteTime - DT - 1e-9) bad.push(`${name}: coyote ${fix(h.coyote)} s`);
        else {
          for (let n = 0; n < 4; n++) g.step(DT, false);
          g.press();
          g.step(DT, false);
          if (!(h.vy < 0)) bad.push(`${name}: a press 33 ms past the edge did not jump`);
        }
      }
    }
  }
  if (!young) bad.push("no dive landed in the last 0.1 s of a piece (the probe found nothing to test)");
  return {
    rule: "E3/E4 dive roll at an edge",
    ok: !bad.length,
    text: bad.length ? bad.slice(0, 4).join("; ") : `${rolls} dive landings on a short dock, barrel or raft (${young} under 0.1 s before its edge): each roll ends at the edge with its coyote time and a press 33 ms past it jumps; ${swipes} swipes during the roll near the edge dive`,
  };
}

// E4. A swiped slide younger than diveBuffer at an edge dives; an older one
// just ends, keeping its coyote time.
function diveBuffer() {
  const v = 450;
  const bad = [];
  for (const before of [0.05, 0.1, 0.2, 0.3]) {
    const g = game([dock(0, 1000)], v);
    const h = g.hero;
    const end = 1000 + HW;
    until(g, () => h.x >= end - before * v);
    g.down();
    until(g, () => !h.ground, 1);
    const want = before < CONFIG.diveBuffer;
    if (h.diving !== want) bad.push(`a slide ${before} s before the edge ${h.diving ? "dived" : "did not dive"}`);
    if (!want && h.coyote < CONFIG.coyoteTime - DT - 1e-9) bad.push(`a slide ${before} s before the edge kept only ${fix(h.coyote)} s of coyote time`);
  }
  return { rule: "E4 dive buffer", ok: !bad.length, text: bad.length ? bad.join("; ") : `a swipe 0.05 or 0.1 s before an edge dives, 0.2 or 0.3 s before just slides off it` };
}

// E27. barrelRun and raftHop over shallows, with no input but one pure tap
// (no held step: a touch released before its commit) each time he is pushed
// against a ledge from the sand: every one climbs out, nothing pins him.
// Then again with each tap made 0.1 s before he reaches the ledge's face.
function shallows() {
  const bad = [];
  let climbs = 0;
  for (const v of [380, 450]) {
    for (const early of [0, 0.1]) {
      const g = game({ seed: 1, chunks: [["start"], ["barrelRun", 0.5, { shallow: true }], ["raftHop", 0.5, { shallow: true }], ["landing"]] }, v);
      const h = g.hero;
      const sand = g.level.platforms.filter((p) => p.type === "sand");
      const sands = sand.length;
      const past = Math.max(...sand.map((p) => p.x + p.w)) + 2 * HW; // on the ledge after the last sand bar
      const name = `${v} px/s${early ? ", taps 0.1 s early" : ""}`;
      let taps = 0;
      let tapped = false; // a tap is in the air: it must come down off the sand
      for (let n = Math.round(60 / DT); n > 0 && g.state === "play" && !(h.x > past && h.ground); n--) {
        const on = h.ground ? h.ground.type : null;
        if (tapped && on) {
          if (on === "sand") bad.push(`${name}: a tap at x=${Math.round(h.x)} came down in the shallows again`);
          tapped = false;
        } else if (!tapped && on === "sand") {
          const face = Math.min(...g.level.platforms.filter((p) => p.type === "dock" && p.x >= h.x).map((p) => p.x));
          if (h.blocked || face - (h.x + HW) <= early * v) {
            g.press();
            taps++;
            tapped = true;
          }
        }
        g.step(DT, false);
      }
      if (!sands) bad.push(`${name}: no sand bar was built`);
      else if (g.pins || g.falls) bad.push(`${name}: ${g.pins} pinned, ${g.falls} falls`);
      else if (!(h.x > past && h.ground)) bad.push(`${name}: never got past the last sand bar`);
      else if (taps !== sands) bad.push(`${name}: ${taps} taps for ${sands} sand bars`);
      climbs += taps;
    }
  }
  return { rule: "E27 a tap climbs out of the shallows", ok: !bad.length, text: bad.length ? bad.join("; ") : `${climbs} pure taps from the sand (pushed against the ledge, or 0.1 s before it) at 380 and 450 px/s all climb out; no pin, no fall` };
}

// E11. A finger that is down but not yet a jump (pressing) counts for a
// stomp's hold from the moment it goes down, exactly as a key held from then.
function pressingHold() {
  const bad = [];
  const rise = (mode, late) => {
    const g = game([dock(0, 8000), { type: "critter", x: 1600, y: 520 }], 450);
    const h = g.hero;
    until(g, () => h.x >= 1600 - 175);
    g.press();
    if (!until(g, () => g.stomps > 0, 2)) return null;
    const y0 = h.y;
    let top = y0;
    let t = 0;
    for (let n = 0; n < 240; n++) {
      const on = t >= late - 1e-9 && t < late + 0.4;
      g.step(DT, mode === "held" && on, mode === "pressing" && on);
      t += DT;
      top = Math.min(top, h.y);
      if (h.ground) break;
    }
    return y0 - top;
  };
  const plain = rise("none", 0);
  const parts = [];
  for (const late of [0, 0.05, 0.09, 0.12]) {
    const a = rise("held", late);
    const b = rise("pressing", late);
    if (a === null || b === null) {
      bad.push(`no stomp (${late} s)`);
      continue;
    }
    if (Math.abs(a - b) > 0.01) bad.push(`down ${late} s after contact: ${fix(b, 1)} px pressing, ${fix(a, 1)} px held`);
    const inGrace = late <= CONFIG.holdGraceStomp + 1e-9;
    if (inGrace === Math.abs(b - plain) < 1) bad.push(`down ${late} s after contact: rise ${fix(b, 1)} px, plain ${fix(plain, 1)} px`);
    parts.push(`${late} s ${fix(b, 1)}`);
  }
  return { rule: "E11 a touch counts for the hold from finger-down", ok: !bad.length, text: bad.length ? bad.join("; ") : `stomp rise with a finger down (not yet a jump) from contact + ${parts.join(", ")} px; the same as a key, plain ${fix(plain, 1)}` };
}

/**
 * E9 on every course: from every respawn point (each safe ledge), with the
 * last safe spot at the far end of the ledge or against the first wall of a
 * row standing on it (where a pin-fall leaves it; walls closer together than
 * he is wide are one row), the respawn must leave respawnLead seconds of
 * running before the first thing that needs an input (the ledge's end, a
 * wall, a low bar). courses: [{ name, def, zone }] (zone: a zone id or null).
 */
export function respawnRunIn(courses) {
  const bad = [];
  let least = Infinity;
  let leastAt = "";
  let points = 0;
  for (const c of courses) {
    const g = new Game(HOOKS);
    const zone = c.zone ? ZONES.find((z) => z.id === c.zone) : undefined;
    g.load(c.def, zone ? { zone } : {});
    const L = g.level;
    const h = g.hero;
    const tall = CONFIG.heroHeight;
    for (const p of L.platforms) {
      if (!p.safe) continue;
      points++;
      const end = p.x + p.w;
      const walls = L.platforms.filter((q) => q !== p && q.solid === "full" && q.x > p.x && q.x < end && q.y < p.y && q.y + q.h > p.y - tall).sort((a, b) => a.x - b.x);
      const bars = L.bars.filter((b) => b.x + b.w > p.x && b.x < end && b.y > p.y - tall);
      const spots = [end + HW - 0.5];
      let last = -Infinity;
      for (const q of walls) {
        if (q.x >= last + 2 * HW + 16) spots.push(q.x - HW);
        last = Math.max(last, q.x + q.w);
      }
      for (const safeX of spots) {
        h.lastSafe = p;
        h.safeX = safeX;
        g.respawn();
        const x = h.x;
        let stop = end + HW;
        for (const q of walls) if (q.x - HW >= x - 1) stop = Math.min(stop, q.x - HW);
        for (const b of bars) if (b.x - HW >= x - 1) stop = Math.min(stop, b.x - HW);
        const v = Math.max(L.speedAt(x), L.speedAt(stop));
        const sec = (stop - x) / v;
        if (sec < least) {
          least = sec;
          leastAt = `${c.name} x=${Math.round(x)}`;
        }
        if (sec < CONFIG.respawnLead - 0.02) bad.push(`${c.name}: respawn at x=${Math.round(x)} has ${fix(sec, 2)} s before ${stop === end + HW ? "the ledge ends" : "a wall or bar"}`);
      }
    }
  }
  return {
    rule: "E9 respawn run-in",
    ok: !bad.length,
    text: bad.length ? `${bad.length} short: ${bad.slice(0, 4).join("; ")}` : `${points} respawn points in ${courses.length} courses, each with at least ${fix(least, 2)} s of running before the first input (${leastAt}); ${CONFIG.respawnLead} s promised`,
  };
}

/**
 * E27 on every course: from every sand bar, a hero wading towards the ledge
 * that ends it climbs out with one pure tap (no held step: a touch released
 * before its commit), made when he is pushed against the ledge's face and
 * again 0.1 s before he reaches it: he comes down on that ledge (or on a
 * float over the sand), never in the shallows again, and nothing pins him.
 * courses: [{ name, def, zone }] as for respawnRunIn.
 */
export function shallowsExits(courses) {
  const bad = [];
  let bars = 0;
  let taps = 0;
  for (const c of courses) {
    const zone = c.zone ? ZONES.find((z) => z.id === c.zone) : undefined;
    const probe = new Game(HOOKS);
    probe.load(c.def, zone ? { zone } : {});
    const sands = probe.level.platforms.filter((p) => p.type === "sand");
    bars += sands.length;
    sands.forEach((s, i) => {
      for (const early of [0, 0.1]) {
        const g = new Game(HOOKS);
        g.load(c.def, zone ? { zone } : {});
        const h = g.hero;
        const sand = g.level.platforms.filter((p) => p.type === "sand")[i];
        const face = sand.x + sand.w; // the ledge that ends the shallows starts here
        // Put him on the sand, wading towards that ledge (the respawn rule
        // places him: half a second or more before it when there is room).
        h.lastSafe = sand;
        h.safeX = face;
        g.respawn();
        const v = g.level.speedAt(face);
        const name = `${c.name}: sand bar at x=${Math.round(sand.x)}-${Math.round(face)}${early ? ", tap 0.1 s early" : ""}`;
        const falls = g.falls;
        let tapped = false;
        let n = Math.round(3 / DT);
        for (; n > 0 && g.state === "play"; n--) {
          if (!tapped && h.ground === sand && (h.blocked || face - (h.x + HW) <= early * v)) {
            g.press();
            tapped = true;
            taps++;
          }
          g.step(DT, false);
          if (tapped && h.ground) break;
        }
        if (!tapped) bad.push(`${name}: never reached the ledge`);
        else if (g.falls !== falls) bad.push(`${name}: a fall (${g.pins ? "pinned" : "in the water"})`);
        else if (!h.ground || h.ground.type === "sand") bad.push(`${name}: the tap came down in the shallows again`);
      }
    });
  }
  return {
    rule: "E27 every sand bar on every course",
    ok: !bad.length,
    text: bad.length ? `${bad.length} fail: ${bad.slice(0, 4).join("; ")}` : bars ? `${taps} pure taps from ${bars} sand bars in ${courses.length} courses all climb out` : `no course has shallows yet (${courses.length} courses)`,
  };
}

// The probes that need no course.
export function ruleProbes() {
  return [diveRoll(), diveBuffer(), shallows(), pressingHold()];
}
