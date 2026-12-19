// Engine rule probes for tools/level-check.html: small scripted runs of the
// real game, each checking one rule of the campaign plan that the planning
// bot never meets on its own (it never misreads, never mistimes a swipe and
// never falls). Each probe returns { rule, ok, text }.
import { CONFIG } from "../www/src/config.js";
import { Game } from "../www/src/game.js";
import { Input } from "../www/src/input.js";
import { barTop } from "../www/src/physics.js";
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
  // No input at all: wading into the ledge's face he is never pinned into a
  // fall; he climbs out by himself after pinFallTime.
  let waded = 0;
  for (const v of [380, 450]) {
    const g = game({ seed: 1, chunks: [["start"], ["barrelRun", 0.5, { shallow: true }], ["landing"]] }, v);
    const h = g.hero;
    const sand = g.level.platforms.find((p) => p.type === "sand");
    if (!sand) continue;
    // Off the first barrel's top into the shallows: no input but the hop off the dock.
    until(g, () => h.x >= sand.x - 0.3 * v);
    const past = sand.x + sand.w + 2 * HW;
    let wade = false;
    for (let n = Math.round(6 / DT); n > 0 && g.state === "play" && !(h.x > past && h.ground && h.ground.type !== "sand"); n--) {
      if (h.ground && h.ground.type === "sand") wade = true;
      g.step(DT, false);
    }
    if (!wade) continue;
    waded++;
    if (g.falls || g.pins) bad.push(`${v} px/s, no tap: ${g.falls} falls (${g.pins} pinned) after wading`);
    else if (!(h.x > past)) bad.push(`${v} px/s, no tap: never climbed out of the shallows`);
  }
  if (!waded) bad.push("no input never reached the shallows (the probe found nothing to test)");
  return { rule: "E27 a tap climbs out of the shallows", ok: !bad.length, text: bad.length ? bad.join("; ") : `${climbs} pure taps from the sand (pushed against the ledge, or 0.1 s before it) at 380 and 450 px/s all climb out; no pin, no fall; with no tap at all he climbs out by himself (${waded} runs)` };
}

// E11 by touch. A finger that is down but not yet a jump (pressing) adds no
// hold until it is decided. If it becomes a jump (game.press, then held, or
// a quick tap, released) its bounce reaches the top a key pressed when the
// finger went down would have reached, the grace counted from finger-down;
// if it becomes a swipe the bounce rises exactly as with no input.
function touchHold() {
  const bad = [];
  const parts = [];
  // One bounce: a stomp (or a spring), contact, then input `mode` from
  // contact + `late` s; returns the rise of his feet over the contact.
  const rise = (kind, mode, late) => {
    const objs = kind === "stomp" ? [dock(0, 8000), { type: "critter", x: 1600, y: 520 }] : [dock(0, 8000), { type: "spring", x: 1600, y: 520 }];
    const g = game(objs, 450);
    const h = g.hero;
    if (kind === "stomp") {
      until(g, () => h.x >= 1600 - 175);
      g.press();
      if (!until(g, () => g.stomps > 0, 2)) return null;
    } else if (!until(g, () => g.bounces > 0, 6)) return null;
    const y0 = h.y; // feet as the bounce leaves (the same in every mode)
    let top = h.y;
    let t = 0;
    let pressed = false;
    for (let n = 0; n < 240; n++) {
      const on = t >= late - 1e-9;
      const decide = late + 0.065; // a touch commits 65 ms after it went down
      let held = false;
      let pressing = false;
      if (mode === "key" || mode === "keyTap") {
        if (on && !pressed) g.press(); // the key goes down (a key is a jump at once)
        pressed = pressed || on;
        held = on && t < late + (mode === "key" ? 0.5 : 0.03);
      } else if (on && mode !== "none") {
        if (mode === "commit" && t >= decide - 1e-9) {
          if (!pressed) g.press();
          pressed = true;
          held = t < late + 0.5;
        } else if (mode === "tap" && t >= late + 0.03 - 1e-9) {
          if (!pressed) g.press();
          pressed = true;
        } else if (mode === "swipe" && t >= late + 0.05 - 1e-9) {
          if (!pressed) g.whistle(); // the finger became a swipe up: no longer pressing
          pressed = true;
        } else pressing = !pressed;
      }
      g.step(DT, held, pressing);
      t += DT;
      top = Math.min(top, h.y);
      if (h.ground) break;
    }
    return y0 - top;
  };
  for (const kind of ["stomp", "spring"]) {
    const grace = kind === "stomp" ? CONFIG.holdGraceStomp : CONFIG.holdGraceSpring;
    const plain = rise(kind, "none", 0);
    if (plain === null) {
      bad.push(`${kind}: no bounce`);
      continue;
    }
    for (const late of [0, 0.05, grace - 0.01, grace + 0.02]) {
      const key = rise(kind, "key", late);
      const commit = rise(kind, "commit", late);
      const keyTap = rise(kind, "keyTap", late);
      const tap = rise(kind, "tap", late);
      const swipe = rise(kind, "swipe", late);
      const at = `${kind}, finger down ${Math.round(late * 1000)} ms after contact`;
      if ([key, commit, keyTap, tap, swipe].some((v) => v === null)) {
        bad.push(`${at}: no bounce`);
        continue;
      }
      if (Math.abs(commit - key) > 2) bad.push(`${at}, a jump 65 ms later: rise ${fix(commit, 1)} px, a key pressed then ${fix(key, 1)}`);
      if (Math.abs(tap - keyTap) > 2) bad.push(`${at}, a tap: rise ${fix(tap, 1)} px, a key tapped then ${fix(keyTap, 1)}`);
      if (Math.abs(swipe - plain) > 0.01) bad.push(`${at}, a swipe up: rise ${fix(swipe, 1)} px, with no input ${fix(plain, 1)}`);
      const inGrace = late <= grace + 1e-9;
      if (inGrace === Math.abs(commit - plain) < 1) bad.push(`${at}: rise ${fix(commit, 1)} px, plain ${fix(plain, 1)} (the grace is ${grace} s)`);
      if (late === 0.05) parts.push(`${kind} ${fix(plain, 1)} plain, finger at +50 ms: jump ${fix(commit, 1)} (key ${fix(key, 1)}), swipe ${fix(swipe, 1)}`);
    }
  }
  return { rule: "E11 a touch's bounce hold counts from finger-down; a swipe adds none", ok: !bad.length, text: bad.length ? bad.slice(0, 4).join("; ") : parts.join("; ") };
}

// E23. Pushed against a wall on his feet, a press that clears it, made at
// any moment up to the pin-fall, never turns into one: the climb along the
// face in the air does not count. A tap for an 80 px crate, a held jump for
// 160 and 200 px walls, a tap at a dock's face from the sand. With no press
// at all the pin-fall comes after pinFallTime.
function pinClimb() {
  const bad = [];
  let tries = 0;
  let pinAt = null;
  const last = CONFIG.pinFallTime - DT;
  const walls = [
    { name: "80 px crate, tap", objs: (x) => [dock(0, 6000), { type: "crate", x, y: 520, w: 80, h: 80 }], hold: 0 },
    { name: "160 px wall, held jump", objs: (x) => [dock(0, 6000), { type: "crate", x, y: 520, w: 80, h: 160 }], hold: 0.5 },
    { name: "200 px wall, held jump", objs: (x) => [dock(0, 6000), { type: "crate", x, y: 520, w: 80, h: 200 }], hold: 0.5 },
    { name: "the shallows' far ledge, tap", objs: (x) => [dock(0, x - 400), { type: "shallows", x: x - 400, w: 400, y: CONFIG.waterY }, dock(x, 6000)], hold: 0, wade: true },
  ];
  for (const v of [380, 540]) {
    for (const w of walls) {
      const delays = [];
      for (let k = 0; k * 0.05 < last - 1e-9; k++) delays.push(k * 0.05);
      delays.push(last);
      for (const d of delays) {
        const g = game(w.objs(1600), v);
        const h = g.hero;
        h.x = w.wade ? 1000 : 1600 - 0.5 * v; // a little way before it (or before the shallows)
        let n0 = null;
        let ok = false;
        const at = Math.round(d / DT); // the press, in steps after the push began
        const hold = Math.round(w.hold / DT);
        for (let n = 0; n < Math.round(5 / DT) && g.state === "play"; n++) {
          if (n0 === null && h.blocked && h.ground) n0 = n;
          const k = n0 === null ? -1 : n - n0;
          if (k === at) g.press();
          g.step(DT, k >= at && k < at + hold);
          if (g.pins || g.falls) break;
          if (h.x > 1600 + 80 + HW && h.ground && h.ground.type !== "sand") {
            ok = true;
            break;
          }
        }
        tries++;
        if (n0 === null) bad.push(`${w.name} at ${v} px/s: never pushed against it`);
        else if (!ok) bad.push(`${w.name} at ${v} px/s, press ${Math.round(d * 1000)} ms into the push: ${g.pins ? "STUCK! (a pin-fall)" : g.falls ? "a fall" : "never got over"}`);
      }
    }
    // No press: the pin-fall, on time.
    const g = game(walls[1].objs(1600), v);
    const h = g.hero;
    h.x = 1600 - 0.5 * v;
    let n0 = null;
    for (let n = 0; n < Math.round(3 / DT) && !g.pins; n++) {
      if (n0 === null && h.blocked && h.ground) n0 = n;
      g.step(DT, false);
      if (g.pins && n0 !== null) pinAt = (n - n0 + 1) * DT;
    }
    if (!g.pins) bad.push(`no press at ${v} px/s: never a pin-fall`);
    else if (Math.abs(pinAt - CONFIG.pinFallTime) > 2 * DT) bad.push(`no press at ${v} px/s: the pin-fall came after ${fix(pinAt)} s`);
  }
  return { rule: "E23 a press that clears a wall is never a pin-fall", ok: !bad.length, text: bad.length ? bad.slice(0, 4).join("; ") : `${tries} presses (a tap at an 80 px crate and at the shallows' far ledge, a held jump at 160 and 200 px walls) at every 50 ms of the push up to ${fix(last)} s, at 380 and 540 px/s: all clear it, none is a pin-fall; with no press the pin-fall comes at ${fix(pinAt)} s` };
}

// A run-onto springboard fires only for a hero on the ground it stands on:
// not from a shelf above it, nor from the floor under a shelf it stands on.
function springTier() {
  const bad = [];
  const v = 450;
  const run = (objs, setup) => {
    const g = game(objs, v);
    setup(g);
    until(g, () => g.hero.x > 2500 || g.bounces > 0, 4);
    return g.bounces;
  };
  // On a shelf (feet 440) over a floor spring at 2100.
  const above = run([dock(0, 9000), { type: "shelf", x: 1700, y: 440, w: 800 }, { type: "spring", x: 2100, y: 520 }], (g) => {
    const h = g.hero;
    const shelf = g.level.platforms.find((p) => p.type === "shelf");
    h.x = 1750;
    h.y = shelf.y;
    h.ground = shelf;
  });
  if (above) bad.push("a floor springboard fired for a hero on a shelf 80 px above it");
  // On the floor under a spring that stands on a shelf (y 380).
  const below = run([dock(0, 9000), { type: "shelf", x: 1900, y: 380, w: 400 }, { type: "spring", x: 2100, y: 380 }], (g) => (g.hero.x = 1700));
  if (below) bad.push("a springboard on a shelf fired for a hero on the floor 140 px under it");
  // The plain case still fires.
  const plain = run([dock(0, 9000), { type: "spring", x: 2100, y: 520 }], (g) => (g.hero.x = 1700));
  if (!plain) bad.push("a floor springboard did not fire for a hero running onto it");
  return { rule: "run-onto springs fire only on their own tier", ok: !bad.length, text: bad.length ? bad.join("; ") : "a floor spring fires for a hero running onto it, not for one on a shelf over it; a spring on a shelf does not fire for a hero on the floor under it" };
}

// A bar under a shelf hangs from the shelf's underside (level.js sets its
// top): a hero running on the shelf over it is not bonked, one standing on
// the floor under it is, and one sliding there is not.
function barUnderShelf() {
  const bad = [];
  const v = 450;
  const objs = () => [dock(0, 9000), { type: "shelf", x: 1800, y: 380, w: 700 }, { type: "bar", x: 2200, w: 90 }];
  // On the shelf.
  {
    const g = game(objs(), v);
    const h = g.hero;
    const shelf = g.level.platforms.find((p) => p.type === "shelf");
    const b = g.level.bars[0];
    if (b.top !== shelf.y + shelf.h) bad.push(`the bar's top is ${b.top}, not the shelf's underside ${shelf.y + shelf.h}`);
    h.x = 1850;
    h.y = shelf.y;
    h.ground = shelf;
    until(g, () => h.x > 2400, 2);
    if (g.bonks) bad.push("a hero running on the shelf over the bar was bonked");
  }
  // On the floor under it: standing, then sliding.
  for (const slide of [false, true]) {
    const g = game(objs(), v);
    const h = g.hero;
    h.x = 1900;
    until(g, () => h.x >= 2200 - HW - 0.25 * v);
    if (slide) g.down();
    until(g, () => h.x > 2400, 2);
    if (slide ? g.bonks : !g.bonks) bad.push(`a hero ${slide ? "sliding" : "standing"} on the floor under the bar was ${slide ? "" : "not "}bonked`);
  }
  // No top: a bar on open floor hangs from above the screen.
  {
    const g = game([dock(0, 9000), { type: "bar", x: 2200, w: 90 }], v);
    if (barTop(g.level.bars[0]) !== -Infinity) bad.push("a bar with nothing over it got a top");
  }
  return { rule: "a bar under a shelf hangs from it", ok: !bad.length, text: bad.length ? bad.join("; ") : "a bar under a MID shelf hangs from its underside: no bonk running on the shelf, a bonk standing under it, none sliding" };
}

// A swipe down is never lost: one during a swiped slide starts it again,
// one in the cooldown after a slide is kept for when it ends. Two bars a
// pulse (0.75 s) apart: whenever slide 1 began, a second swipe made at any
// time from 0.5 s to 0.02 s before bar 2 gets him under it.
function slideAgain() {
  const bad = [];
  let runs = 0;
  const v = 450;
  const b1 = 2000;
  const b2 = b1 + Math.round(0.75 * v);
  const front = (x) => x - HW; // hero x as his front reaches a bar at x
  for (const s1 of [0.05, 0.15, 0.3, 0.5]) {
    for (let s2 = 0.5; s2 >= 0.02 - 1e-9; s2 -= 0.02) {
      const g = game([dock(0, 9000), { type: "bar", x: b1, w: 60 }, { type: "bar", x: b2, w: 90 }], v);
      const h = g.hero;
      h.x = 1500;
      let did1 = false;
      let did2 = false;
      while (g.state === "play" && h.x < b2 + 200) {
        if (!did1 && h.x >= front(b1) - v * s1) {
          g.down();
          did1 = true;
        } else if (!did2 && h.x >= front(b2) - v * s2) {
          g.down();
          did2 = true;
        }
        g.step(DT, false);
      }
      runs++;
      if (g.bonks) bad.push(`slide 1 ${s1} s before bar 1, swipe 2 ${fix(s2, 2)} s before bar 2: ${g.bonks} bonks`);
    }
  }
  return { rule: "a swipe down during or just after a slide is never lost", ok: !bad.length, text: bad.length ? `${bad.length} of ${runs}: ${bad.slice(0, 3).join("; ")}` : `${runs} runs under two bars 0.75 s apart (slide 1 begun 0.05-0.5 s before bar 1, swipe 2 at every 20 ms from 0.5 to 0.02 s before bar 2): no bonk` };
}

// input.js, scripted (a clock of its own, no page events): every finger is
// followed on its own. A second finger's swipe never ends the first one's
// hold; its tap or held jump takes the jump over (a resting thumb never
// holds another thumb's taps up), a tap leaving the first finger's swing or
// glide going (hang). Short fast flicks are swipes.
function fingers() {
  const bad = [];
  let T = 0;
  const make = () => new Input({}, () => ({ x: -10, y: -10 }), { now: () => T, listen: false });
  const ev = (id, y) => ({ pointerId: id, clientY: y, clientX: 10, pointerType: "touch" });
  // Play [ms, what, id, y] steps (what: down, move, up); update every 16 ms.
  const play = (inp, steps, until = 900) => {
    const log = [];
    const states = [];
    let i = 0;
    steps = steps.slice().sort((a, b) => a[0] - b[0]);
    for (T = 0; T <= until; T += 4) {
      while (i < steps.length && steps[i][0] <= T) {
        const [, what, id, y] = steps[i++];
        inp[what](ev(id, y));
      }
      if (T % 16 === 0) inp.update();
      for (const e of inp.take()) log.push(`${e}@${T}`);
      states.push({ T, held: inp.held, hang: inp.hang, pressing: inp.pressing });
    }
    return { log, at: (t) => states.find((s) => s.T >= t) };
  };
  const flick = (t0, id, y0, dy, dur) => {
    const out = [];
    for (let k = 1; k <= 3; k++) out.push([t0 + Math.round((dur * k) / 3), "move", id, y0 + Math.round((dy * k) / 3)]);
    return out;
  };
  const expect = (name, cond, got) => {
    if (!cond) bad.push(`${name} (${got})`);
  };
  // 1. Thumb 1 holds; thumb 2 flicks up: a whistle, thumb 1 still holds.
  {
    const r = play(make(), [[0, "down", 1, 300], [100, "down", 2, 300], ...flick(116, 2, 300, -90, 48), [200, "up", 2, 210], [600, "up", 1, 300]]);
    expect("a second thumb's flick up while the first holds", r.log.join(" ") === "jump@80 whistle@132" && r.at(300).held && r.at(590).held && !r.at(610).held, `${r.log.join(" ")}, held at 300 ${r.at(300).held}`);
  }
  // 2. Thumb 1 holds; thumb 2 taps: a jump at its release; the hold is over, the hang is not.
  {
    const r = play(make(), [[0, "down", 1, 300], [200, "down", 2, 300], [240, "up", 2, 300], [600, "up", 1, 300]]);
    expect("a second thumb's tap while the first holds", r.log.join(" ") === "jump@80 jump@240" && r.at(220).held && !r.at(250).held && r.at(250).hang && !r.at(610).hang, `${r.log.join(" ")}, at 250 held ${r.at(250).held} hang ${r.at(250).hang}`);
  }
  // 3. Thumb 1 holds; thumb 2 holds too, and lifts first: the hold ends with it.
  {
    const r = play(make(), [[0, "down", 1, 300], [200, "down", 2, 300], [400, "up", 2, 300], [600, "up", 1, 300]]);
    expect("a second thumb's held jump takes the hold over", r.at(300).held && !r.at(410).held && !r.at(410).hang, `${r.log.join(" ")}, at 410 held ${r.at(410).held} hang ${r.at(410).hang}`);
  }
  // 4. A resting thumb; the other taps: a short hop (not held).
  {
    const r = play(make(), [[0, "down", 1, 300], [800, "down", 2, 300], [840, "up", 2, 300]], 900);
    expect("a resting thumb does not hold another thumb's tap", r.log.join(" ") === "jump@80 jump@840" && !r.at(844).held, `${r.log.join(" ")}, held after the tap ${r.at(844).held}`);
  }
  // 5. Short fast flicks: down 40 px in 40 ms (released at 50 ms), or 39 px
  // running off the glass; up 35 px in 32 ms.
  {
    const a = play(make(), [[0, "down", 1, 300], ...flick(8, 1, 300, 40, 40), [50, "up", 1, 340]]);
    expect("a short flick down", a.log.join(" ") === "down@48", a.log.join(" "));
    const b = play(make(), [[0, "down", 1, 351], ...flick(16, 1, 351, 39, 48), [70, "up", 1, 390]]);
    expect("a flick down off the bottom of the glass", b.log.join(" ") === "down@64", b.log.join(" "));
    const c = play(make(), [[0, "down", 1, 300], ...flick(8, 1, 300, -35, 32), [60, "up", 1, 265]]);
    expect("a short flick up", c.log.join(" ") === "whistle@40", c.log.join(" "));
  }
  // 6. Not swipes: a tap that wobbles 10 px; a slow drag of 50 px over 200 ms (a held jump).
  {
    const a = play(make(), [[0, "down", 1, 300], [20, "move", 1, 306], [36, "move", 1, 310], [44, "up", 1, 310]]);
    expect("a tap that wobbles 10 px", a.log.join(" ") === "jump@44", a.log.join(" "));
    const steps = [[0, "down", 1, 300]];
    for (let k = 1; k <= 12; k++) steps.push([k * 16, "move", 1, 300 + Math.round((50 * k) / 12)]);
    steps.push([500, "up", 1, 350]);
    const b = play(make(), steps);
    expect("a slow 50 px drag", b.log.join(" ") === "jump@128" && b.at(300).held, b.log.join(" "));
  }
  // 7. pressing: only while a finger is neither a jump nor a swipe yet.
  {
    const r = play(make(), [[0, "down", 1, 300], ...flick(100, 2, 300, -90, 48), [90, "down", 2, 300], [300, "up", 2, 210], [400, "up", 1, 300]]);
    expect("pressing", r.at(20).pressing && !r.at(84).pressing && r.at(95).pressing && !r.at(120).pressing, `at 20 ${r.at(20).pressing}, 84 ${r.at(84).pressing}, 95 ${r.at(95).pressing}, 120 ${r.at(120).pressing}`);
  }
  return { rule: "touch input: fingers, takeovers and flicks", ok: !bad.length, text: bad.length ? bad.join("; ") : "a second thumb's flick never ends the first's hold, its tap takes the jump over (the first keeps a swing or glide while it stays down), its held jump takes all; a resting thumb never holds a tap up; short fast flicks (40 px in 40 ms, 39 px off the glass's edge, 35 px up) are swipes, a 10 px wobble and a slow 50 px drag are not" };
}

// Two thumbs on a real hookSwing: one holds the hook (it grabs and is let
// go at the end of the swing on its own), the other whistles or taps in the
// middle of the swing. The swing goes on, and he lands as he does with one
// thumb. Played through input.js as the game is (held, pressing, hang).
function twoThumbs() {
  const bad = [];
  const results = [];
  let T = 0;
  for (const v of [410, 480]) {
    const def = { seed: 7, chunks: [["start"], ["hookSwing", 0.5], ["landing"]] };
    const probe = game(def, v);
    const hook = probe.level.hooks[0];
    // The ledge the swing is taken from: he starts on it.
    const ledge = probe.level.platforms.filter((p) => p.type === "dock" && p.x + p.w <= hook.x).sort((a, b) => b.x - a.x)[0];
    // The thumb goes down at a fixed x before the hook, found with no second thumb.
    const run = (pressX, second) => {
      const g = game(def, v);
      const h = g.hero;
      const from = g.level.platforms.find((p) => p.type === "dock" && p.x === ledge.x);
      h.x = from.x + 30;
      h.y = from.y;
      h.ground = from;
      const inp = new Input({}, () => ({ x: -10, y: -10 }), { now: () => T, listen: false });
      const ev = (id, y) => ({ pointerId: id, clientY: y, clientX: 10, pointerType: "touch" });
      T = 0;
      let downAt = null;
      let grabAt = null;
      let secondDone = false;
      for (let n = 0; n < Math.round(6 / DT) && g.state === "play"; n++) {
        T = n * DT * 1000;
        if (downAt === null && h.x >= pressX) {
          inp.down(ev(1, 300));
          downAt = T;
        }
        if (grabAt === null && h.swing) grabAt = T;
        if (grabAt !== null && second && !secondDone && T >= grabAt + 80) {
          secondDone = true;
          inp.down(ev(2, 300));
          if (second === "whistle") {
            inp.move(ev(2, 260));
            inp.move(ev(2, 210));
          }
        }
        if (secondDone && second && T >= grabAt + 120 && inp.fingers.has(2)) inp.up(ev(2, second === "whistle" ? 210 : 300));
        if (downAt !== null && !h.swing && grabAt !== null && h.ground && inp.fingers.has(1)) inp.up(ev(1, 300));
        if (n % 2 === 0) {
          inp.update();
          for (const e of inp.take()) {
            if (e === "jump") g.press();
            else if (e === "whistle") g.whistle();
            else if (e === "down") g.down();
          }
        }
        g.step(DT, inp.held, inp.pressing, inp.hang);
        if (g.falls || (grabAt !== null && h.ground && h.ground.type === "dock" && h.ground.x > hook.x)) break;
      }
      // Across: on the ledge past the hook, with no fall on the way.
      return { grabbed: grabAt !== null, falls: g.falls, x: Math.round(h.x), landed: !!h.ground && h.ground.x > hook.x };
    };
    let pressX = null;
    for (let x = ledge.x + 40; x < ledge.x + ledge.w + 20; x += 10) {
      const r = run(x, null);
      if (r.grabbed && !r.falls && r.landed) {
        pressX = x;
        break;
      }
    }
    if (pressX === null) {
      bad.push(`${v} px/s: no one-thumb way across the hook found`);
      continue;
    }
    for (const second of ["whistle", "tap"]) {
      const r = run(pressX, second);
      results.push(`${v} px/s + ${second}: ${r.falls ? "FELL" : "across"}`);
      if (!r.grabbed || r.falls || !r.landed) bad.push(`${v} px/s: a second thumb's ${second} mid-swing: ${r.falls ? "he fell" : "he did not get across"}`);
    }
  }
  return { rule: "two thumbs on a hook", ok: !bad.length, text: bad.length ? bad.join("; ") : `one thumb holds a hookSwing to its end while the other whistles or taps mid-swing: ${results.join(", ")}` };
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
      const bars = L.bars.filter((b) => b.x + b.w > p.x && b.x < end && b.y > p.y - tall && barTop(b) < p.y);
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
  return [diveRoll(), diveBuffer(), shallows(), touchHold(), pinClimb(), springTier(), barUnderShelf(), slideAgain(), fingers(), twoThumbs()];
}
