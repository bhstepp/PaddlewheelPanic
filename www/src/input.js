// Tap, hold and swipe (up and down) detection from one pointer at a time,
// plus desktop keys.
//
// A touch becomes a jump (held while the finger stays down) after
// tapCommitMs, or at once if it is released sooner (a short hop). A touch
// that has moved swipeSuspectPx up or down may be the start of a swipe, so it
// waits longer, until swipeSuspectMaxMs at most. A touch that becomes a swipe
// before it was committed never jumps. While it waits it is `pressing`: the
// game counts it for the hold of a jump or bounce only (so a bounce's hold
// grace runs from the moment the finger goes down, as it does for a key).
//
// Swipes are found in a sliding window: a move of swipeMinPx within
// swipeMaxMs at any time during the touch, so a flick also works in the
// middle of a held touch (hold to jump higher, flick down to dive; hang on a
// hook, flick up to whistle). Each direction fires once per touch. A finger
// that stays down after a flick down still counts as held (the held flick:
// the bounce a dive ends on rides it).
//
// Touches count anywhere on the page, the bars beside or above the canvas
// too. A new finger takes over from one already down: that one's press
// counts as made (a tap, if it was not yet a jump) and its hold ends.
import { CONFIG } from "./config.js";

export class Input {
  constructor(canvas, toLogical) {
    this.canvas = canvas;
    this.toLogical = toLogical;
    this.events = [];       // "jump" | "whistle" | "down" | "pause"
    this.held = false;      // jump is being held
    this.pointer = null;    // the one tracked pointer
    this.keyJump = false;
    this.onScreenTap = null; // (x, y) => true if the UI consumed the tap
    this.coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;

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
    e.preventDefault();
    if (e.pointerType === "touch") this.coarse = true;
    // Buttons first, for every finger (a second finger can press pause).
    // Only taps on the canvas can hit one (x < 0 is how keys are passed).
    const p = this.toLogical(e.clientX, e.clientY);
    const onCanvas = p.x >= 0 && p.x <= CONFIG.width && p.y >= 0 && p.y <= CONFIG.height;
    if (onCanvas && this.onScreenTap && this.onScreenTap(p.x, p.y)) return;
    if (this.pointer) this.letGo(this.pointer, true); // the new finger takes over
    const t0 = performance.now();
    this.pointer = {
      id: e.pointerId,
      sy: e.clientY,
      t0,
      trail: [{ t: t0, y: e.clientY }], // positions within the last swipeMaxMs
      moved: 0,         // furthest it has moved up or down from where it started
      committed: false, // it has become a jump
      swiped: false,    // it became a swipe before that: it never jumps
      up: false,        // the swipe up (whistle) has fired
      dn: false,        // the swipe down has fired
    };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {}
  }

  move(e) {
    const p = this.pointer;
    if (!p || e.pointerId !== p.id) return;
    this.track(p, e.clientY);
  }

  // A new position: look for a swipe in the window.
  track(p, y) {
    const c = CONFIG;
    const now = performance.now();
    p.moved = Math.max(p.moved, Math.abs(y - p.sy));
    // Keep the positions since the window began, plus the last one before
    // it (where the finger still was when the window began).
    const trail = p.trail;
    trail.push({ t: now, y });
    while (trail.length > 2 && now - trail[1].t >= c.swipeMaxMs) trail.shift();
    let lo = y;
    let hi = y;
    for (const s of trail) {
      if (s.y < lo) lo = s.y;
      if (s.y > hi) hi = s.y;
    }
    if (!p.up && hi - y >= c.swipeMinPx) {
      p.up = true;
      this.swipe(p, "whistle");
    }
    if (!p.dn && y - lo >= c.swipeMinPx) {
      p.dn = true;
      this.swipe(p, "down");
    }
  }

  swipe(p, ev) {
    if (!p.committed) p.swiped = true;
    this.events.push(ev);
    this.held = this.keyJump || this.pointerHeld();
  }

  // The finger counts as held once it is a jump, or after a flick down.
  pointerHeld() {
    const p = this.pointer;
    return !!p && (p.committed || p.dn);
  }

  // A finger is down that is neither a jump nor a swipe yet (it is waiting
  // for tapCommitMs): the game counts it for a jump's or bounce's hold.
  get pressing() {
    const p = this.pointer;
    return !!p && !p.committed && !p.swiped;
  }

  up(e, cancelled = false) {
    const p = this.pointer;
    if (!p || e.pointerId !== p.id) return;
    // A fast flick may only show its full length on release.
    if (!cancelled) this.track(p, e.clientY);
    this.letGo(p, !cancelled);
  }

  // The tracked finger is done (lifted, cancelled, or taken over by a new
  // one). If it was neither a jump nor a swipe yet and `tap`, it was a
  // quick tap: jump now, released straight away (short hop).
  letGo(p, tap) {
    if (tap && !p.committed && !p.swiped) this.events.push("jump");
    this.pointer = null;
    this.held = this.keyJump;
  }

  // Called once per frame to resolve pending touches.
  update() {
    const p = this.pointer;
    if (!p || p.committed || p.swiped) return;
    const dt = performance.now() - p.t0;
    const suspect = p.moved >= CONFIG.swipeSuspectPx;
    if ((!suspect && dt >= CONFIG.tapCommitMs) || dt >= CONFIG.swipeSuspectMaxMs) {
      p.committed = true;
      this.held = true;
      this.events.push("jump");
    }
  }

  key(e, isDown) {
    const k = e.code;
    if (k === "Space") {
      e.preventDefault();
      if (isDown && !e.repeat) {
        if (this.onScreenTap && this.onScreenTap(-1, -1)) return;
        this.keyJump = true;
        this.held = true;
        this.events.push("jump");
      } else if (!isDown) {
        this.keyJump = false;
        this.held = this.pointerHeld();
      }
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
    this.keyJump = false;
    this.pointer = null;
  }
}
