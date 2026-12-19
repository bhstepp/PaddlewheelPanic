// Hero movement and collisions, run at a fixed step: running, variable
// jumps, slides and dives, landing on platforms, rubber-hose swinging from
// hooks, and the movement effects of instrument power-ups.
import { CONFIG } from "./config.js";

const NONE = Object.freeze([]);

export function createHero(x, y) {
  return {
    x,
    y,
    vy: 0,
    boost: 0, // extra horizontal speed from a swing fling
    ground: null,
    coyote: 0,
    buffer: 0,
    holding: false, // the hold of the current jump or bounce may still apply
    holdT: 0,       // s since take-off (or a bounce's contact)
    holdOn: false,  // ...and the jump input has been down for it
    holdGrace: 0,   // a bounce's hold may still begin this long after contact
    holdForce: false, // this bounce gets the full hold whatever the input does (spring catch)
    pendT: -1,      // a finger that is not yet a jump went down this long after the bounce's contact (-1: none)
    pendJump: false, // ...and it has just become a jump (game.press): the hold it would have had is given now
    springPress: false, // a grounded press is being kept for the springboard just ahead
    sliding: false, // swiped down on the ground: the low box (slideHeight) for slideTime
    slideT: 0,      // s since the slide began
    slideSwiped: false, // ...a swipe began it (not a dive roll or a bonk): only then can an edge turn it into a dive
    slideCD: 0,
    slideBuf: 0,    // a swipe down made during the slide cooldown, kept this long (slideBuffer)
    diving: false,  // swiped down in the air: falling fast until he lands or bounces
    squash: 1,
    invuln: 0,
    hurtT: 0,
    whistleT: 0,
    whistleCD: 0,
    phase: 0,
    state: "run", // run | splash | won | caught
    stateT: 0,
    speed: 0,
    lastSafe: null,
    safeX: x,
    swing: null, // { hook, L, theta, omega, t }
    grabCD: 0,
    power: null, // { kind, t, uses }
    airT: 0,
  };
}

// The hero's box (feet at h.y): only slideHeight tall while he slides.
export function heroRect(h) {
  const tall = boxHeight(h);
  return { x: h.x - CONFIG.heroHalfWidth, y: h.y - tall, w: CONFIG.heroHalfWidth * 2, h: tall };
}

function boxHeight(h) {
  return h.sliding ? CONFIG.slideHeight : CONFIG.heroHeight;
}

function overlapsX(h, p) {
  return h.x + CONFIG.heroHalfWidth > p.x && h.x - CONFIG.heroHalfWidth < p.x + p.w;
}

/**
 * Could he stand up here? False while anything solid is in the part of the
 * standing box above the slide box: a bar (bars: { x, w, y, top } filling
 * top..y: from above the screen, or from the underside of what it hangs
 * from, down to its bottom edge y), a full solid, or the underside of a
 * top-solid plank. Bouncers (springs and balloons) do not count. A slide
 * lasts while this is false.
 */
export function headroom(h, platforms, bars = NONE) {
  const top = h.y - CONFIG.heroHeight;
  const low = h.y - CONFIG.slideHeight;
  for (const p of platforms) {
    if (!p.solid || p.type === "spring" || p.type === "balloon" || !overlapsX(h, p)) continue;
    if (p.y < low && p.y + p.h > top) return false;
  }
  for (const b of bars) if (b.y > top && barTop(b) < low && overlapsX(h, b)) return false;
  return true;
}

// The top of the space a bar fills: the underside of what it hangs from, or
// (top null) above the screen.
export function barTop(b) {
  return b.top ?? -Infinity;
}

// Take off: a jump (a press) or, with vy, a bounce. A bounce's hold may begin
// up to `grace` seconds after contact (see the hold in stepHero).
export function startJump(h, events, vy = CONFIG.jumpVelocity, grace = 0) {
  h.vy = -vy;
  h.ground = null;
  h.coyote = 0;
  h.buffer = 0;
  h.holding = true;
  h.holdT = 0;
  h.holdOn = false;
  h.holdGrace = grace;
  h.holdForce = false;
  h.pendT = -1;
  h.pendJump = false;
  h.springPress = false;
  h.slideBuf = 0;
  if (h.sliding) endSlide(h);
  h.diving = false;
  h.squash = 1.28;
  h.airT = 0;
  events.jump?.(h);
}

// Swipe down on the ground: slide with the low box (swiped: true). A dive
// that lands rolls into one too, and a bar he bonks knocks him into one
// (swiped: false): those just end at an edge (E3), only a swiped one can
// become a dive there (E4).
export function startSlide(h, events = {}, swiped = false) {
  h.sliding = true;
  h.slideT = 0;
  h.slideSwiped = swiped;
  h.squash = 1;
  events.slide?.(h, swiped);
}

export function endSlide(h) {
  h.sliding = false;
  h.slideSwiped = false;
  h.slideCD = CONFIG.slideCooldown;
}

// The shortest ledge a respawn gets its full run-in on at run speed v
// (E9): respawnInset onto it, then respawnLead seconds of running before
// its end. A shorter one is not a respawn point (see loadLevel).
export function respawnRoom(v) {
  return CONFIG.respawnInset + CONFIG.respawnLead * v;
}

// Swipe down in the air: fall fast, with no hold, glide or grab, until he
// lands (and rolls into a slide) or bounces.
export function startDive(h, events = {}) {
  h.diving = true;
  h.vy = Math.max(h.vy, CONFIG.diveVelocity);
  h.holding = false;
  h.pendT = -1;
  h.pendJump = false;
  h.coyote = 0;
  h.buffer = 0;
  h.gliding = false;
  events.dive?.(h);
}

// Swipe down on a hook: just let go, a straight drop with no fling.
export function dropFromHook(h) {
  if (!h.swing) return;
  h.swing = null;
  h.boost = 0;
  h.vy = 0;
  h.grabCD = CONFIG.hookRegrab;
  h.holding = false;
  h.pendT = -1;
  h.airT = 0;
}

// A run-onto springboard whose trigger he reaches within springCatch seconds:
// a press now is not a jump but is kept for the spring, which fires anyway
// and then gets the full hold (see Game.bounce).
function springAhead(h, platforms) {
  const reach = h.speed * CONFIG.springCatch;
  for (const p of platforms) {
    if (p.type !== "spring" || !p.solid || p.squish >= 0.2 || Math.abs(p.base - h.y) > 2) continue;
    if (p.x + 8 - h.x <= reach && h.x < p.x + p.w - 8) return true;
  }
  return false;
}

// How far above the feet the hero hangs from a hook (the raised hand).
export const GRIP = Math.round(CONFIG.hookGrip * CONFIG.heroScale);

function tryGrab(h, hooks, events) {
  if (h.grabCD > 0 || h.ground || h.state !== "run") return false;
  const cx = h.x;
  const cy = h.y - GRIP;
  for (const k of hooks) {
    if (k.x < h.x - 30) continue;
    const dx = cx - k.x;
    const dy = cy - k.y;
    const d = Math.hypot(dx, dy);
    if (d > CONFIG.hookReach || dy < 30) continue;
    const L = Math.max(CONFIG.hookMinLength, Math.min(CONFIG.hookMaxLength, d));
    const theta = Math.atan2(dx, dy);
    const vx = h.speed + h.boost;
    // Project the current velocity onto the swing's tangent.
    let omega = (vx * Math.cos(theta) - h.vy * Math.sin(theta)) / L;
    // Every swing carries at least the same energy: hookSwingSpeed at the
    // bottom of the arc, wherever the hook was caught. So a swing held to
    // the end always flings him the same way.
    const v2 = CONFIG.hookSwingSpeed ** 2 - 2 * CONFIG.gravity * L * (1 - Math.cos(theta));
    omega = Math.max(omega, Math.sqrt(Math.max(0, v2)) / L, CONFIG.hookMinOmega);
    h.swing = { hook: k, L, theta, omega, t: 0 };
    h.vy = 0;
    h.boost = 0;
    h.holding = false;
    h.pendT = -1;
    k.grabbed = 1;
    events.grab?.(h, k);
    return true;
  }
  return false;
}

function stepSwing(h, dt, held, platforms, events) {
  const s = h.swing;
  s.t += dt;
  // Pendulum, with a little pump so the swing always carries forward.
  s.omega += -(CONFIG.gravity / s.L) * Math.sin(s.theta) * dt;
  if (s.omega > 0) s.omega *= 1 + CONFIG.hookPump * dt;
  s.theta += s.omega * dt;
  const prevY = h.y;
  h.x = s.hook.x + Math.sin(s.theta) * s.L;
  h.y = s.hook.y + Math.cos(s.theta) * s.L + GRIP;
  const release = !held || s.theta > CONFIG.hookAutoRelease || s.t > CONFIG.hookMaxTime;
  if (release) {
    const v = s.omega * s.L;
    h.boost = Math.max(-h.speed * 0.4, v * Math.cos(s.theta) - h.speed);
    h.vy = -v * Math.sin(s.theta);
    h.swing = null;
    h.grabCD = CONFIG.hookRegrab;
    h.holding = false;
    h.squash = 1.2;
    h.airT = 0;
    events.release?.(h, s);
    return;
  }
  // Landing on something while swinging down ends the swing.
  if (h.y > prevY) {
    for (const p of platforms) {
      if (!p.solid || !overlapsX(h, p)) continue;
      if (prevY <= p.y + 3 && h.y >= p.y) {
        h.y = p.y;
        h.vy = 0;
        h.swing = null;
        h.ground = p;
        h.boost = 0;
        h.grabCD = CONFIG.hookRegrab;
        events.land?.(h, p);
        return;
      }
    }
  }
}

// A finger that went down pendT s after a bounce's contact, within its hold
// grace, has become a jump now, `late` s after contact (held: it is still
// down; else it was a quick tap, already lifted). Nothing has been added for
// it so far: he has risen as if no input had come. He is given the hold a
// key pressed when the finger went down (and lifted now, or still held to
// contact + jumpHoldMax) would have given him: its speed now, plus enough to
// make up the height that key would have gained meanwhile, so he reaches the
// same top. A finger that became a swipe instead never adds any hold.
function lateHold(h, late, held) {
  const c = CONFIG;
  const g = c.gravity;
  const gh = c.jumpHoldGravity * g;
  const k = g - gh; // px/s of speed a held step keeps per s, over a free one
  const H = c.jumpHoldMax;
  const t0 = Math.min(h.pendT, late);
  const a = Math.min(late, H);
  const ahead = k * ((a * a - t0 * t0) / 2 + H * (late - a)); // the key would be this much higher now
  const vKey = k * a - h.vy; // ...and rising this fast
  const T = held ? Math.max(0, H - late) : 0; // hold left to run (none for a tap)
  const want = ahead + rise(vKey, T, g, gh);
  h.vy = -speedToRise(want, T, g, gh);
  h.holdOn = true;
}

// How far he rises from upward speed v with hold gravity gh for T s, then
// gravity g; and its inverse.
function rise(v, T, g, gh) {
  if (v <= 0) return 0;
  if (v <= gh * T) return (v * v) / (2 * gh);
  const u = v - gh * T;
  return v * T - (gh * T * T) / 2 + (u * u) / (2 * g);
}

function speedToRise(R, T, g, gh) {
  if (R <= 0) return 0;
  if (R <= (gh * T * T) / 2) return Math.sqrt(2 * gh * R);
  const u = -g * T + Math.sqrt(g * g * T * T - g * gh * T * T + 2 * g * R);
  return u + gh * T;
}

/**
 * Advance the hero by dt.
 * held: is the jump input held. platforms: solid things. hooks: grab points.
 * bars: low hanging bars ({ x, w, y, top }: y is the bottom edge), which keep
 * a slide going while they are overhead.
 * baseSpeed: the level's run speed where he is (px/s, see level.speedAt).
 * events: { jump(h), land(h, p), grab(h, hook), release(h, swing),
 * bump(h, p), slide(h, swiped), dive(h), swipeDive(h) } callbacks (release
 * gets the swing that ended: its t is the time he hung on; slide's swiped:
 * a kept swipe down started it; swipeDive: a kept swipe down turned into a
 * dive at an edge).
 * pressing: a finger is down that is not yet a jump or a swipe (a touch
 * waits tapCommitMs before it is one, see input.js). It does nothing until
 * it is decided: if it becomes a jump (game.press marks pendJump) within a
 * bounce's hold grace, counted from the moment it went down, the bounce gets
 * the hold a key pressed then would have given it; if it becomes a swipe it
 * never adds any hold.
 * hang: a finger that was a jump is still down although a newer tap took
 * the jump over (input.js): it keeps a swing or a glide going, nothing else.
 */
export function stepHero(h, dt, held, platforms, baseSpeed, events, hooks = NONE, bars = NONE, pressing = false, hang = held) {
  const c = CONFIG;
  h.blocked = false; // set again below if he is pushed against a wall this step
  h.squash += (1 - h.squash) * Math.min(1, dt * 11);
  if (h.sliding) {
    h.squash = 1; // the slide is drawn to fit its box
    h.slideT += dt;
  }
  h.invuln = Math.max(0, h.invuln - dt);
  h.hurtT = Math.max(0, h.hurtT - dt);
  h.whistleT = Math.max(0, h.whistleT - dt);
  h.whistleCD = Math.max(0, h.whistleCD - dt);
  h.buffer = Math.max(0, h.buffer - dt);
  if (h.buffer === 0) h.springPress = false;
  h.coyote = Math.max(0, h.coyote - dt);
  h.grabCD = Math.max(0, h.grabCD - dt);
  h.slideCD = Math.max(0, h.slideCD - dt);
  h.slideBuf = Math.max(0, h.slideBuf - dt);
  h.stateT += dt;

  if (h.state === "won") {
    h.speed = Math.max(0, h.speed - c.winBrake * dt);
  } else if (h.state === "caught") {
    h.speed = 0;
  } else {
    h.speed = baseSpeed * (h.power?.kind === "washboard" ? c.dashMultiplier : 1);
  }

  if (h.swing) {
    stepSwing(h, dt, held || hang, platforms, events);
    return;
  }

  // Ride moving platforms.
  if (h.ground) {
    h.x += h.ground.dx;
    h.y = h.ground.y;
  }

  // Horizontal: auto-run, plus any swing fling while airborne.
  const prevX = h.x;
  h.x += (h.speed + (h.ground ? 0 : h.boost)) * dt;
  if (!h.ground) h.boost *= Math.exp(-c.boostDecay * dt);
  const tall = boxHeight(h); // a sliding hero passes under what would stop him standing
  for (const p of platforms) {
    if (p.solid !== "full") continue;
    if (!overlapsX(h, p)) continue;
    const feetInside = h.y > p.y + 6;
    const headInside = h.y - tall < p.y + p.h;
    if (feetInside && headInside && prevX + c.heroHalfWidth <= p.x + 2) {
      h.x = p.x - c.heroHalfWidth; // bumped into the side
      h.blocked = true;
      h.boost = 0;
      events.bump?.(h, p);
    }
  }
  if (h.ground) h.phase += dt * h.speed * c.strideRate;

  // Jump (buffered, with coyote time). A press while something solid is
  // over a slide is kept until he can stand up (a slide is never cut short
  // under a solid); a grounded press just before a run-onto springboard is
  // kept for the spring (spring catch).
  if (h.buffer > 0 && (h.ground || h.coyote > 0) && h.state === "run") {
    if (h.sliding && h.ground && !headroom(h, platforms, bars)) h.buffer = c.jumpBuffer;
    else if (h.ground && springAhead(h, platforms)) {
      h.buffer = c.jumpBuffer;
      h.springPress = true;
    } else startJump(h, events, h.ground?.jumpVelocity ?? c.jumpVelocity);
  }

  if (h.ground) {
    // Still supported?
    if (!h.ground.solid || !overlapsX(h, h.ground)) {
      h.ground = null;
      h.coyote = c.coyoteTime;
      h.vy = 0;
      h.airT = 0;
      // A swipe down kept from the slide cooldown and still waiting to
      // slide, as he runs off an edge: a dive, as a young slide's would be.
      const kept = h.slideBuf > 0;
      h.slideBuf = 0;
      if (h.sliding) {
        // Running off an edge ends a slide (E3: a dive roll's, or the one a
        // bonk forces, keeps its coyote time). A slide a swipe began only
        // just now becomes a dive instead (E4, the dive buffer), so an early
        // swipe at a drop still dives.
        const young = h.slideSwiped && h.slideT < c.diveBuffer;
        endSlide(h);
        if (young) startDive(h, events);
      } else if (kept && h.state === "run") {
        startDive(h);
        events.swipeDive?.(h);
      }
    } else {
      if (h.ground.safe) {
        h.lastSafe = h.ground;
        h.safeX = h.x;
      }
      // A swipe down kept from the slide cooldown: it slides now.
      if (h.slideBuf > 0 && !h.sliding && h.slideCD <= 0 && h.state === "run") {
        h.slideBuf = 0;
        startSlide(h, events, true);
      }
      // The slide ends on time unless something solid is still overhead.
      if (h.sliding && h.slideT >= c.slideTime && headroom(h, platforms, bars)) endSlide(h);
      return;
    }
  }
  if (h.sliding) endSlide(h); // knocked into the air
  h.slideBuf = 0; // a swipe kept for a slide is gone once he is in the air

  h.airT += dt;
  // Airborne: variable jump height while held. A bounce's hold may begin up
  // to holdGrace after contact: the speed lost since contact is made up at
  // once and the hold then runs to contact + jumpHoldMax, exactly as if the
  // input had been down from contact. Letting go ends it. A finger that goes
  // down within the grace but is not yet a jump (pressing) keeps the hold
  // open until it is decided (see lateHold).
  let gScale = 1;
  if (h.holding) {
    h.holdT += dt;
    const late = h.holdT - dt; // a hold starting now would have started this long after take-off
    if (h.pendT >= 0 && (h.pendJump || !pressing)) {
      // The finger has been decided: a jump gets its hold now, a swipe none.
      if (h.pendJump && !h.holdOn && h.vy < 0 && !h.diving) lateHold(h, late, held);
      h.pendT = -1;
      h.pendJump = false;
    }
    const down = held || h.holdForce;
    if (h.vy >= 0 || h.diving) h.holding = false;
    else if (h.holdOn) {
      if (down && h.holdT < c.jumpHoldMax) gScale = c.jumpHoldGravity;
      else h.holding = false;
    } else if (down && late <= h.holdGrace + 1e-6 && h.holdT < c.jumpHoldMax) {
      h.holdOn = true;
      h.vy -= (1 - c.jumpHoldGravity) * c.gravity * late;
      gScale = c.jumpHoldGravity;
    } else if (pressing && h.pendT < 0 && late <= h.holdGrace + 1e-6) {
      h.pendT = late; // a finger went down: wait to see whether it becomes a jump
    } else if (h.pendT < 0 && late >= h.holdGrace - 1e-6) h.holding = false;
    if (!h.holding) {
      h.pendT = -1;
      h.pendJump = false;
    }
  }
  // Trombone: hold to glide on the way down (not in a dive); a finger a
  // newer tap took the jump over from keeps a glide it holds going (hang).
  const gliding = h.power?.kind === "trombone" && (held || (hang && h.gliding)) && h.vy > 0 && !h.diving;
  h.gliding = gliding;
  if (gliding) gScale = c.glideGravity;
  h.vy = Math.min(gliding ? c.glideMaxFall : c.maxFallSpeed, h.vy + c.gravity * gScale * dt);
  const prevY = h.y;
  h.y += h.vy * dt;

  for (const p of platforms) {
    if (!p.solid || !overlapsX(h, p)) continue;
    if (h.vy >= 0) {
      const prevTop = p.y - p.dy;
      // The side check above lets feet up to 6 px below a full solid's top
      // past its corner: they land on it (else he would sink into it).
      if (prevY <= prevTop + (p.solid === "full" ? 6 : 3) && h.y >= p.y) {
        h.y = p.y;
        h.vy = 0;
        h.ground = p;
        h.holding = false;
        h.pendT = -1;
        h.pendJump = false;
        h.boost = 0;
        const dived = h.diving; // still set while the landing is handled
        events.land?.(h, p);
        if (dived) {
          h.diving = false;
          // A dive that lands on ground rolls into a slide (a bouncer under
          // him has already sent him up again).
          if (h.ground === p && h.state === "run") startSlide(h, events);
        }
        return;
      }
    } else if (p.solid === "full") {
      const bottom = p.y + p.h;
      if (prevY - c.heroHeight >= bottom - 1 && h.y - c.heroHeight < bottom) {
        h.y = bottom + c.heroHeight;
        h.vy = 0;
        h.holding = false;
        h.pendT = -1;
        h.pendJump = false;
      }
    }
  }

  if (held && !h.diving) tryGrab(h, hooks, events);
}
