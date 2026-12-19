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
    springPress: false, // a grounded press is being kept for the springboard just ahead
    sliding: false, // swiped down on the ground: the low box (slideHeight) for slideTime
    slideT: 0,      // s since the slide began
    slideSwiped: false, // ...a swipe began it (not a dive roll or a bonk): only then can an edge turn it into a dive
    slideCD: 0,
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
 * standing box above the slide box: a bar (bars: { x, w, y } hanging down to
 * y), a full solid, or the underside of a top-solid plank. Bouncers (springs
 * and balloons) do not count. A slide lasts while this is false.
 */
export function headroom(h, platforms, bars = NONE) {
  const top = h.y - CONFIG.heroHeight;
  const low = h.y - CONFIG.slideHeight;
  for (const p of platforms) {
    if (!p.solid || p.type === "spring" || p.type === "balloon" || !overlapsX(h, p)) continue;
    if (p.y < low && p.y + p.h > top) return false;
  }
  for (const b of bars) if (b.y > top && overlapsX(h, b)) return false;
  return true;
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
  h.springPress = false;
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
  events.slide?.(h);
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

/**
 * Advance the hero by dt.
 * held: is the jump input held. platforms: solid things. hooks: grab points.
 * bars: low hanging bars ({ x, w, y }: y is the bottom edge), which keep a
 * slide going while they are overhead.
 * baseSpeed: the level's run speed where he is (px/s, see level.speedAt).
 * events: { jump(h), land(h, p), grab(h, hook), release(h, swing),
 * bump(h, p), slide(h), dive(h) } callbacks (release gets the swing that
 * ended: its t is the time he hung on).
 * pressing: a finger is down that is not yet a jump or a swipe (a touch
 * waits tapCommitMs before it is one, see input.js). It counts as held for
 * the hold of a jump or bounce, and only for that: the bounce hold grace
 * (E11) runs from the moment the finger goes down, as it does for a key.
 */
export function stepHero(h, dt, held, platforms, baseSpeed, events, hooks = NONE, bars = NONE, pressing = false) {
  const c = CONFIG;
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
  h.stateT += dt;

  if (h.state === "won") {
    h.speed = Math.max(0, h.speed - c.winBrake * dt);
  } else if (h.state === "caught") {
    h.speed = 0;
  } else {
    h.speed = baseSpeed * (h.power?.kind === "washboard" ? c.dashMultiplier : 1);
  }

  if (h.swing) {
    stepSwing(h, dt, held, platforms, events);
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
  h.blocked = false;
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
    } else startJump(h, events);
  }

  if (h.ground) {
    // Still supported?
    if (!h.ground.solid || !overlapsX(h, h.ground)) {
      h.ground = null;
      h.coyote = c.coyoteTime;
      h.vy = 0;
      h.airT = 0;
      if (h.sliding) {
        // Running off an edge ends a slide (E3: a dive roll's, or the one a
        // bonk forces, keeps its coyote time). A slide a swipe began only
        // just now becomes a dive instead (E4, the dive buffer), so an early
        // swipe at a drop still dives.
        const young = h.slideSwiped && h.slideT < c.diveBuffer;
        endSlide(h);
        if (young) startDive(h, events);
      }
    } else {
      if (h.ground.safe) {
        h.lastSafe = h.ground;
        h.safeX = h.x;
      }
      // The slide ends on time unless something solid is still overhead.
      if (h.sliding && h.slideT >= c.slideTime && headroom(h, platforms, bars)) endSlide(h);
      return;
    }
  }
  if (h.sliding) endSlide(h); // knocked into the air

  h.airT += dt;
  // Airborne: variable jump height while held. A bounce's hold may begin up
  // to holdGrace after contact: the speed lost since contact is made up at
  // once and the hold then runs to contact + jumpHoldMax, exactly as if the
  // input had been down from contact. Letting go ends it. A finger counts
  // from the moment it goes down (pressing).
  let gScale = 1;
  if (h.holding) {
    h.holdT += dt;
    const late = h.holdT - dt; // a hold starting now would have started this long after take-off
    const down = held || pressing || h.holdForce;
    if (h.holdT >= c.jumpHoldMax || h.vy >= 0 || h.diving) h.holding = false;
    else if (down && (h.holdOn || late <= h.holdGrace + 1e-6)) {
      if (!h.holdOn) {
        h.holdOn = true;
        h.vy -= (1 - c.jumpHoldGravity) * c.gravity * late;
      }
      gScale = c.jumpHoldGravity;
    } else if (h.holdOn || late >= h.holdGrace - 1e-6) h.holding = false;
  }
  // Trombone: hold to glide on the way down (not in a dive).
  const gliding = h.power?.kind === "trombone" && held && h.vy > 0 && !h.diving;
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
      }
    }
  }

  if (held && !h.diving) tryGrab(h, hooks, events);
}
