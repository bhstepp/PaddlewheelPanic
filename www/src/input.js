// Tap, hold and swipe (up and down) detection from every finger on the page,
// plus desktop keys.
//
// A touch becomes a jump (held while the finger stays down) after
// tapCommitMs, or at once if it is released sooner (a short hop). A touch
// that has moved swipeSuspectPx up or down may be the start of a swipe, so it
// waits longer, until swipeSuspectMaxMs at most. A touch that becomes a swipe
// before it was committed never jumps. While it waits it is `pressing`: it
// does nothing yet, but if it does become a jump, a bounce's hold grace is
// counted from the moment it went down (see stepHero), as for a key.
//
// Swipes are found in a sliding window: a move of swipeMinPx within
// swipeMaxMs, or a fast flick of flickMinPx within flickMaxMs (a short one,
// or one that runs off the edge of the glass), at any time during the touch,
// so a flick also works in the middle of a held touch (hold to jump higher,
// flick down to dive; hang on a hook, flick up to whistle). Each direction
// fires once per touch. A finger that stays down after a flick down still
// counts as held (the held flick: the bounce a dive ends on rides it).
//
// Touches count anywhere on the page, the bars beside or above the canvas
// too, and every finger is followed on its own. A finger that becomes a jump
// (committed, or released as a tap) takes the jump over from the fingers
// already down: their hold ends (a thumb resting on the glass never holds
// another thumb's taps up). A finger that only swipes takes nothing over: a
// second thumb can whistle or dive while the first holds a hook or a jump.
// A finger a tap took over from still keeps a swing or a glide it holds
// going while it stays down (`hang`); one a newer held jump took over from
// does not.
import { CONFIG } from "./config.js";

export class Input {
  // opts.now: the clock (ms; performance.now). opts.listen: false leaves the
  // page's events alone (for scripted checks, which call down/move/up).
  constructor(canvas, toLogical, opts = {}) {
    this.canvas = canvas;
    this.toLogical = toLogical;
    this.now = opts.now ?? (() => performance.now());
    this.events = [];       // "jump" | "whistle" | "down" | "pause"
    this.held = false;      // the jump is held: a key, or a finger that is a jump (or a held flick) and not taken over
    this.hang = false;      // ...or a finger a tap took the jump over from, still down: keeps a swing or glide going
    this.fingers = new Map(); // pointerId -> the finger's state
    this.keyJump = false;
    this.onScreenTap = null; // (x, y) => true if the UI consumed the tap
    this.coarse = globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (opts.listen === false) return;

    // The whole page: the canvas is letterboxed, and a thumb on the bars
    // beside it must still jump.
    window.addEventListener("pointerdown", (e) => this.down(e));
    window.addEventListener("pointermove", (e) => this.move(e));
    window.addEventListener("pointerup", (e) => this.up(e));
    window.addEventListener("pointercancel", (e) => this.up(e, true));
    window.addEventListener("keydown", (e) => this.key(e, true));
    window.addEventListener("keyup", (e) => this.key(e, false));
    // Block long-press menus and double-tap gestures.
    window.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("gesturestart", (e) => e.preventDefault());
  }

  down(e) {
    e.preventDefault?.();
    if (e.pointerType === "touch") this.coarse = true;
    // Buttons first, for every finger (a second finger can press pause).
    // Only taps on the canvas can hit one (x < 0 is how keys are passed).
    const p = this.toLogical(e.clientX, e.clientY);
    const onCanvas = p.x >= 0 && p.x <= CONFIG.width && p.y >= 0 && p.y <= CONFIG.height;
    if (onCanvas && this.onScreenTap && this.onScreenTap(p.x, p.y)) return;
    // The first finger of a new touch (or a mouse press): no other one can
    // still be down, so any left over lost its lift and is forgotten.
    if (e.isPrimary) this.fingers.clear();
    const t0 = this.now();
    this.fingers.set(e.pointerId, {
      sy: e.clientY,
      t0,
      trail: [{ t: t0, y: e.clientY }], // positions within the last swipeMaxMs
      moved: 0,         // furthest it has moved up or down from where it started
      committed: false, // it has become a jump
      swiped: false,    // it became a swipe before that: it never jumps
      up: false,        // the swipe up (whistle) has fired
      dn: false,        // the swipe down has fired
      out: false,       // a newer finger took the jump over: it holds nothing...
      gone: false,      // ...not even a swing or a glide (a newer held jump took it over)
    });
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {}
  }

  move(e) {
    const f = this.fingers.get(e.pointerId);
    if (f) this.track(f, e.clientY);
  }

  // A new position: look for a swipe in the window.
  track(f, y) {
    const c = CONFIG;
    const now = this.now();
    f.moved = Math.max(f.moved, Math.abs(y - f.sy));
    // Keep the positions since the window began, plus the last one before
    // it (where the finger still was when the window began).
    const trail = f.trail;
    trail.push({ t: now, y });
    while (trail.length > 2 && now - trail[1].t >= c.swipeMaxMs) trail.shift();
    // The furthest it has come up and down to here, over the whole window
    // and over its last flickMaxMs (from where the finger was as that began).
    let lo = y;
    let hi = y;
    for (const s of trail) {
      if (s.y < lo) lo = s.y;
      if (s.y > hi) hi = s.y;
    }
    let flo = y;
    let fhi = y;
    for (let i = trail.length - 1; i >= 0; i--) {
      const s = trail[i];
      if (s.y < flo) flo = s.y;
      if (s.y > fhi) fhi = s.y;
      if (now - s.t > c.flickMaxMs) break;
    }
    if (!f.up && (hi - y >= c.swipeMinPx || fhi - y >= c.flickMinPx)) {
      f.up = true;
      this.swipe(f, "whistle");
    }
    if (!f.dn && (y - lo >= c.swipeMinPx || y - flo >= c.flickMinPx)) {
      f.dn = true;
      this.swipe(f, "down");
    }
  }

  swipe(f, ev) {
    if (!f.committed) f.swiped = true;
    this.events.push(ev);
    this.sync();
  }

  // Finger f has become a jump: it takes the jump over from every other
  // finger that holds one (a jump, or a held flick). A held one (committed)
  // takes their swings and glides too.
  takeOver(f, held) {
    f.out = false;
    f.gone = false;
    for (const o of this.fingers.values()) {
      if (o === f || !(o.committed || o.dn)) continue;
      o.out = true;
      if (held) o.gone = true;
    }
  }

  // held and hang, from the keys and the fingers down.
  sync() {
    let held = this.keyJump;
    let hang = false;
    for (const f of this.fingers.values()) {
      if (!f.committed && !f.dn) continue;
      if (!f.out) held = true;
      if (!f.gone) hang = true;
    }
    this.held = held;
    this.hang = held || hang;
  }

  // A finger is down that is neither a jump nor a swipe yet (it is waiting
  // for tapCommitMs): see stepHero for what the game makes of it.
  get pressing() {
    for (const f of this.fingers.values()) if (!f.committed && !f.swiped) return true;
    return false;
  }

  up(e, cancelled = false) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    // A fast flick may only show its full length on release.
    if (!cancelled) this.track(f, e.clientY);
    this.fingers.delete(e.pointerId);
    if (!cancelled && !f.committed && !f.swiped) {
      // A quick tap: jump now, released straight away (a short hop).
      this.events.push("jump");
      this.takeOver(f, false);
    }
    this.sync();
  }

  // Called once per frame to resolve waiting touches.
  update() {
    const now = this.now();
    for (const f of this.fingers.values()) {
      if (f.committed || f.swiped) continue;
      const dt = now - f.t0;
      const suspect = f.moved >= CONFIG.swipeSuspectPx;
      if ((!suspect && dt >= CONFIG.tapCommitMs) || dt >= CONFIG.swipeSuspectMaxMs) {
        f.committed = true;
        this.events.push("jump");
        this.takeOver(f, true);
      }
    }
    this.sync();
  }

  key(e, isDown) {
    const k = e.code;
    if (k === "Space") {
      e.preventDefault();
      if (isDown && !e.repeat) {
        if (this.onScreenTap && this.onScreenTap(-1, -1)) return;
        this.keyJump = true;
        this.events.push("jump");
      } else if (!isDown) {
        this.keyJump = false;
      }
      this.sync();
    } else if (k === "Enter" && isDown && !e.repeat) {
      if (this.onScreenTap) this.onScreenTap(-1, -1);
    } else if ((k === "KeyW" || k === "ArrowUp") && isDown && !e.repeat) {
      e.preventDefault();
      this.events.push("whistle");
    } else if ((k === "KeyS" || k === "ArrowDown") && isDown && !e.repeat) {
      e.preventDefault();
      this.events.push("down");
    } else if ((k === "Escape" || k === "KeyP") && isDown && !e.repeat) {
      this.events.push("pause");
    }
  }

  take() {
    const ev = this.events;
    this.events = [];
    return ev;
  }

  reset() {
    this.events = [];
    this.held = false;
    this.hang = false;
    this.keyJump = false;
    this.fingers.clear();
  }
}
