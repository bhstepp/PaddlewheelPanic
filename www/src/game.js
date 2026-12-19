// One run of a level: world state, rules, and world rendering.
import { CONFIG } from "./config.js";
import { loadLevel, speedProfile } from "./level.js";
import { createHero, stepHero, heroRect, startJump, startSlide, startDive, dropFromHook, headroom, barTop } from "./physics.js";
import { createChaser } from "./entities/chasers.js";
import { POWER_NAMES, POWER_TIPS, instrument } from "./entities/mechanics.js";
import { FX } from "./fx.js";
import { drawHero } from "./art/hero.js";
import { drawPaperFinish } from "./art/scenery.js";
import { getTheme } from "./art/themes/index.js";
import { zoneOf } from "./zones/index.js";
import { SONGS } from "./music/songs.js";

const W = CONFIG.width;

// Ghost recordings store a pose's index here: only ever append.
export const POSES = ["run", "jump", "fall", "swing", "hurt", "dance", "caught", "stand", "slide", "dive"];

// Platforms that keep time with the song (on the music clock): they move on
// through a hit-stop.
const CLOCKED = new Set(["lift", "raft", "barrel", "balloon", "beat"]);

export class Game {
  constructor(hooks) {
    this.hooks = hooks; // { sfx(name), haptic(kind), win(result), lose(result) }
    this.fx = new FX();
  }

  // def: a level definition. opts.zone overrides the zone (daily matinee);
  // opts.ghost is a recorded run to race against; opts.musicOffset (s) is
  // where the music clock starts (the song's downbeat is at 0; the level
  // check plays every level at several offsets).
  load(def, opts = {}) {
    this.def = def;
    this.mode = opts.mode ?? "level";
    this.zone = opts.zone ?? zoneOf(def.id);
    this.theme = getTheme(this.zone.theme);
    this.songId = this.zone.song;
    this.bpm = SONGS[this.songId].bpm;
    this.beatsPerBar = SONGS[this.songId].meter ?? 4;
    this.musicOffset = opts.musicOffset ?? 0;
    this.speedRange = speedProfile(def, this.zone);
    this.boat = createChaser(this.theme.chaser);
    this.ghostRun = opts.ghost ?? null;
    this.reset();
  }

  reset() {
    this.level = loadLevel(this.def, this.theme, { bpm: this.bpm, meter: this.beatsPerBar, speed: this.speedRange });
    const first = this.level.platforms.find((p) => p.type === "dock");
    this.hero = createHero(first.x + 80, first.y);
    this.hero.ground = first;
    this.hero.lastSafe = first;
    this.camX = 0;
    this.boss = this.level.boss;
    // The Captain meter: where it starts, how fast it creeps up (%/s: the
    // level's own, else the chase's or the zone's), and what a lever pulls off.
    this.meter = this.boss ? CONFIG.boss.meterStart : CONFIG.meterStart;
    this.meterPeak = this.meter;
    this.creep = this.def.creep ?? (this.boss ? CONFIG.boss.creep : (CONFIG.creep[this.zone.id] ?? 0));
    this.lever = this.def.lever ?? CONFIG.boss.lever;
    this.notes = 0; // notes collected (alt ones too)
    this.bonus = 0; // style bonus (never counts toward the note star)
    this.combo = 0;
    this.comboT = 0; // s since the last style event
    this.bestCombo = 0;
    this.bestOpen = false; // the combo going now is the best one so far
    this.comboBrokeAtFt = null; // where the best combo ended (null: it never did)
    this.comboBrokeBy = null; // ...and what ended it: hit, bonk, fall, practice, blocked or timeout
    this.styleEvents = 0;
    this.totalNotes = this.level.notes.length;
    this.par = this.level.par; // notes that count toward the note star (all but the alt ones)
    this.falls = 0;
    this.hits = 0;
    this.bonks = 0; // bumped a low bar standing up
    this.oops = 0; // practice pieces touched
    this.stomps = 0; // critters squashed by landing on them
    this.slides = 0; // swipes down that started a slide
    this.dives = 0; // ...or a dive (a hook drop is neither)
    this.bounces = 0; // springs, balloons and critters bounced off (stomps included)
    this.pins = 0; // pinned against a wall until it counted as a fall
    this.encoresOffered = this.level.encores; // prize chords
    this.encoresTaken = 0;
    this.chordGot = new Array(this.level.encores).fill(0); // notes taken of each chord
    this.reel = false;
    this.reelSeen = false; // the reel has been inside the view
    this.blockT = 0; // s in a row pushed against a wall (on his feet)
    this.pinnedBy = null; // ...and what he was pushed against
    this.climbed = false; // he has hopped out of the shallows by himself and not yet left the sand
    this.time = 0;
    this.runTime = 0;
    this.state = "play"; // play | won | caught | done
    this.endT = 0;
    this.hint = null; // the card showing: { hint: { text, desktop, teach }, t, end }
    this.freezeT = 0; // s of hit-stop left (the music clock runs on through it)
    this.setMusicTime(this.musicOffset ?? 0);
    this.boat.reset();
    this.fx.reset();
    // Ghost recording (20 samples a second).
    this.record = [];
    this.recT = 0;
  }

  get distanceFt() {
    return Math.floor(Math.min(this.hero.x, this.level.landing.x) / this.level.pxPerFt);
  }

  // The music clock: the game's own, in seconds from the song's first
  // downbeat. It moves on one physics step at a time (also through a
  // hit-stop), so a run plays the same every time; the song is kept on it
  // (main.js, audio.follow). Everything that keeps time with the song reads
  // beatCount.
  setMusicTime(t) {
    const beatLen = 60 / this.bpm;
    const b = t / beatLen;
    this.beatCount = b;
    this.beatPhase = b - Math.floor(b);
    const k = Math.max(0, 1 - this.beatPhase * 3.5);
    this.beat = k * k;
    this.musicT = t;
  }

  onBeat() {
    const beatLen = 60 / this.bpm;
    const b = this.musicT / beatLen;
    return Math.abs(b - Math.round(b)) * beatLen <= CONFIG.beatWindow;
  }

  // A tutorial card. It stays CONFIG.hintTime, or, if it teaches an input
  // (teach: tap, hold, whistle, slide, dive or hook), until that input has
  // been made once (CONFIG.hintMax at most).
  showHint(text, desktop = text, teach = null) {
    this.hint = { hint: { text, desktop, teach }, t: 0, end: teach ? CONFIG.hintMax : CONFIG.hintTime };
  }

  // The player has just made input `kind`: a card that teaches it goes.
  taught(kind) {
    const c = this.hint;
    if (c && c.hint.teach === kind) c.end = Math.min(c.end, c.t + CONFIG.hintFade);
  }

  // A hit-stop: the world holds still for `sec`, except the music clock and
  // what keeps time with it (G3 feel uses it; nothing calls it yet).
  freeze(sec) {
    this.freezeT = Math.max(this.freezeT, sec);
  }

  // One step of a hit-stop: the music clock runs on, and so do the pieces on
  // it (lifts, rafts, barrels, balloons, beat floors, ghosts), carrying the
  // hero along if he stands on one.
  keepTime(dt) {
    const h = this.hero;
    // In the same order as step(): the pieces move to the clock, then it advances.
    for (const p of this.level.platforms) if (CLOCKED.has(p.type)) p.update(0, this);
    for (const c of this.level.critters) if (c.type === "ghost") c.update(0, this);
    if (h.ground && CLOCKED.has(h.ground.type)) {
      h.x += h.ground.dx;
      h.y = h.ground.y;
    }
    this.setMusicTime(this.musicT + dt);
  }

  // A jump press. A finger that went down during a bounce's hold grace and
  // has now become a jump (input.js) gets that bounce's hold (see stepHero).
  press() {
    const h = this.hero;
    if (this.state !== "play" || h.state !== "run") return;
    h.buffer = CONFIG.jumpBuffer;
    if (h.pendT >= 0) h.pendJump = true;
  }

  // Swipe down: a slide on the ground, a dive in the air; on a hook it just
  // lets go (a straight drop).
  down() {
    const h = this.hero;
    if (this.state !== "play" || h.state !== "run") return;
    if (h.swing) {
      dropFromHook(h);
      this.hooks.sfx("dive");
    } else if (h.ground) {
      if (h.slideCD > 0) {
        // Just after a slide: kept, and it slides as soon as it can (or
        // dives, if he runs off an edge first).
        h.slideBuf = CONFIG.slideBuffer;
        return;
      }
      // A swipe starts a slide. One during a slide starts its time again
      // (a swiped one, so that an edge just ahead still turns it into a
      // dive, E4): a second bar right after the first needs no wait.
      startSlide(h, {}, true);
      this.slid();
    } else if (!h.diving) {
      startDive(h);
      this.dives++;
      this.hooks.sfx("dive");
      this.taught("dive");
    }
  }

  // A swipe down started a slide (or started it again).
  slid() {
    const h = this.hero;
    this.slides++;
    this.fx.dust(h.x - 10, h.y);
    this.hooks.sfx("slide");
    this.taught("slide");
  }

  // A word about the hero, drawn behind his back so it never covers him: its
  // right end just behind him, its middle at chest height. (He only ever
  // runs right, so it can never cover him later either.)
  heroPop(text) {
    const h = this.hero;
    const k = CONFIG.heroScale;
    this.fx.pop(h.x - (h.power ? 124 : 84) * k, h.y - 140 * k, text, "right");
  }

  // Swipe up: a whistle, or a BOOM while carrying the bass drum.
  whistle() {
    const h = this.hero;
    if (this.state !== "play" || h.state !== "run") return;
    if (h.power?.kind === "drum" && h.power.uses > 0) {
      this.drumBoom();
      this.taught("whistle");
      return;
    }
    if (h.whistleCD > 0) return;
    this.taught("whistle");
    h.whistleCD = CONFIG.whistleCooldown;
    h.whistleT = 0.45;
    this.hooks.sfx("whistle");
    this.fx.whistle(h.x + 30, h.y - 80);
    const lo = h.x - CONFIG.whistleRangeBehind;
    const hi = h.x + CONFIG.whistleRangeAhead;
    for (const c of this.level.critters) {
      if (c.x > lo && c.x < hi) c.whistled();
    }
    // Barrels in range pop (a style event each), but never the one he
    // stands on: he would drop for a reason he cannot see.
    for (const p of this.level.platforms) {
      if (p.type === "barrel" && !p.popped && p !== h.ground && p.x + p.w > lo && p.x < hi) {
        p.pop(this);
        this.hooks.sfx("pop");
        this.style("POP!");
      }
    }
    for (const s of this.level.switches) {
      if (this.leverAnswers(s)) this.flipSwitch(s);
    }
  }

  // Would a whistle now (or, drum, a BOOM) pull lever s? A floor lever
  // answers from leverRangeAhead before it to whistleRangeBehind past it (a
  // BOOM: within drumRadius); a raised one only while he is on the ground
  // with his feet within leverReach of its base, as well.
  leverAnswers(s, drum = false) {
    const h = this.hero;
    if (s.used) return false;
    if (drum ? Math.abs(s.x - h.x) >= CONFIG.drumRadius : !(s.x > h.x - CONFIG.whistleRangeBehind && s.x < h.x + CONFIG.leverRangeAhead)) return false;
    return !s.raised || (!!h.ground && Math.abs(h.y - s.y) <= CONFIG.leverReach);
  }

  // A lever's label lights while a swipe up now would pull it.
  leverLit(s) {
    const h = this.hero;
    if (this.state !== "play" || h.state !== "run") return false;
    if (h.power?.kind === "drum" && h.power.uses > 0) return this.leverAnswers(s, true);
    return h.whistleCD <= 0 && this.leverAnswers(s);
  }

  drumBoom() {
    const h = this.hero;
    h.power.uses--;
    if (h.power.uses <= 0) h.power = null;
    h.whistleT = 0.3;
    this.hooks.sfx("boom");
    this.hooks.haptic("heavy");
    if (!h.ground && !h.swing) h.vy = Math.max(h.vy, 900);
    this.fx.shockwave(h.x, h.y - 20);
    this.heroPop("BOOM!");
    const R = CONFIG.drumRadius;
    for (const c of this.level.critters) if (Math.abs(c.x - h.x) < R) c.whistled();
    for (const p of this.level.platforms) {
      if (p.breakable && !p.broken && Math.abs(p.x - h.x) < R) this.smash(p);
    }
    for (const s of this.level.switches) if (this.leverAnswers(s, true)) this.flipSwitch(s);
  }

  smash(p) {
    p.broken = true;
    p.solid = null;
    this.fx.debris(p.x + p.w / 2, p.y + p.h / 2);
    this.hooks.sfx("pop");
  }

  flipSwitch(s) {
    s.used = true;
    s.lit = false;
    this.addMeter(-this.lever);
    this.boat.knock?.();
    this.boat.toot();
    this.hooks.sfx("crash");
    this.hooks.haptic("success");
    this.fx.pop(s.x, s.y - 110, "CRASH! TAKE THAT, CAPTAIN!");
  }

  // Launch the hero upward off a springboard or a balloon (a style event).
  // Holding rides it higher; the hold may begin up to holdGraceSpring after
  // contact. A press kept for this springboard (spring catch) gets the full
  // hold. (x, y): the top middle of the bouncer.
  bounce(v, x, y, text, allowHold = true) {
    const h = this.hero;
    const caught = h.springPress;
    startJump(h, {}, v, CONFIG.holdGraceSpring);
    h.holding = allowHold;
    h.holdForce = allowHold && caught;
    this.bounces++;
    this.hooks.sfx("bounce");
    this.hooks.haptic("light");
    this.fx.dust(x, y + 6, 0.6);
    this.style(text);
  }

  // He came down on critter c (falling, feet above its middle). Awake, it is
  // squashed flat (STOMP!); stunned, it gives the super bounce (BOING!). At
  // the end of a dive either bounce is slamBoost harder (SLAM!). Holding
  // rides it higher, as a jump, and the hold may begin up to holdGraceStomp
  // after contact.
  stomp(c) {
    const h = this.hero;
    const slam = h.diving;
    const boing = c.stun > 0;
    let v = CONFIG.stompVelocity;
    let word = "STOMP!";
    if (boing) {
      v = CONFIG.critterBounceVelocity;
      word = "BOING!";
      c.squish = 1;
    } else {
      c.stomped();
      this.stomps++;
    }
    if (slam) {
      v *= CONFIG.slamBoost;
      word = "SLAM!";
    }
    startJump(h, {}, v, CONFIG.holdGraceStomp);
    this.bounces++;
    this.hooks.sfx(slam ? "slam" : boing ? "bounce" : "stomp");
    this.hooks.haptic(slam ? "medium" : "light");
    this.fx.dust(c.x, c.cy - c.r * 0.5);
    this.style(word);
  }

  // A style event (an on-beat landing, STOMP, SLAM, BOING, a spring or
  // balloon bounce, a hook fling, a barrel popped by a whistle, a DODGE):
  // the combo climbs, its level is added to the bonus, and the Captain drops
  // back a little.
  style(word) {
    if (this.state !== "play") return;
    this.combo = Math.min(CONFIG.comboMax, this.combo + 1);
    if (this.combo > this.bestCombo) {
      this.bestCombo = this.combo;
      this.bestOpen = true;
      this.comboBrokeAtFt = null;
      this.comboBrokeBy = null;
    }
    this.comboT = 0;
    this.styleEvents++;
    this.bonus += this.combo;
    this.addMeter(-(this.boss ? CONFIG.boss.style : CONFIG.meterStyle));
    this.heroPop(this.combo > 1 ? `${word} ×${this.combo}` : word);
  }

  // The combo ends. why: hit, bonk, fall, practice, blocked or timeout.
  endCombo(why) {
    if (this.combo > 0 && this.bestOpen) {
      this.comboBrokeAtFt = this.distanceFt;
      this.comboBrokeBy = why;
    }
    this.bestOpen = false;
    this.combo = 0;
    this.comboT = 0;
  }

  // The Captain meter moves by v, kept between meterFloor (a banked lead) and 100.
  addMeter(v) {
    this.meter = Math.max(CONFIG.meterFloor, Math.min(100, this.meter + v));
    if (this.meter > this.meterPeak) this.meterPeak = this.meter;
  }

  // held: the jump input is held. pressing: a finger is down that is not yet
  // a jump or a swipe (input.js): if it becomes a jump, a bounce's hold grace
  // counts from when it went down (see stepHero). hang: a finger a newer tap
  // took the jump over from is still down: it keeps a swing or glide going.
  step(dt, held, pressing = false, hang = held) {
    if (this.freezeT > 0) {
      this.freezeT = Math.max(0, this.freezeT - dt);
      this.keepTime(dt);
      return;
    }
    this.time += dt;
    const h = this.hero;
    const L = this.level;

    for (const p of L.platforms) p.update(dt, this);
    for (const c of L.critters) c.update(dt, this);
    for (const d of L.decos) d.update(dt, this);
    for (const k of L.hooks) k.update(dt, this);
    for (const b of L.bars) b.update(dt, this);
    this.fx.update(dt);

    if (this.state === "play") this.runTime += dt;

    // Power-up timer.
    if (h.power) {
      h.power.t -= dt;
      if (h.power.t <= 0) h.power = null;
    }

    if (h.state === "splash") {
      h.stateT += dt;
      if (h.stateT > CONFIG.splashTime) this.respawn();
    } else {
      const wasGround = !!h.ground;
      const airT = h.airT;
      stepHero(
        h,
        dt,
        held,
        L.platforms,
        L.speedAt(h.x),
        {
          jump: () => {
            this.hooks.sfx("jump");
            this.hooks.haptic("light");
            this.taught("tap");
          },
          grab: () => {
            this.hooks.sfx("grab");
            this.hooks.haptic("light");
            this.taught("hook");
          },
          release: (hero, s) => {
            this.hooks.sfx("jump");
            if (s && s.t >= CONFIG.flingStyle) this.style("FLING!");
          },
          bump: (hero, p) => {
            this.pinnedBy = p;
            if (hero.power?.kind === "washboard" && p.breakable && !p.broken) this.smash(p);
          },
          land: (hero, p) => {
            hero.squash = 0.72;
            // A landing from a dive raises a bigger cloud (and rolls into a slide).
            this.fx.dust(hero.x, hero.y, hero.diving ? 2.2 : 1);
            this.hooks.sfx("land");
            if (!wasGround && this.state === "play" && airT > 0.2) this.landedOnBeat(hero);
            p.onLand?.(hero, this);
          },
          // A dive landing rolls into a slide (no new move: not counted); a
          // swipe kept from the slide cooldown starts one (counted).
          slide: (hero, swiped) => (swiped ? this.slid() : this.hooks.sfx("slide")),
          // A slide a swipe began only just now ran off an edge and became
          // a dive (E4; a dive roll or a bonk's slide never does): that
          // swipe counts as a dive, not a slide.
          dive: () => {
            this.slides = Math.max(0, this.slides - 1);
            this.dives++;
            this.hooks.sfx("dive");
            this.taught("dive");
          },
          // ...and so does a swipe kept from the slide cooldown at an edge.
          swipeDive: () => {
            this.dives++;
            this.hooks.sfx("dive");
            this.taught("dive");
          },
        },
        L.hooks,
        L.bars,
        pressing,
        hang,
      );

      // Fell off into the hazard below.
      if (h.y > CONFIG.waterY + CONFIG.drownDepth && this.state === "play") this.fell();
    }

    if (this.state === "play") {
      // The Captain creeps up all the time, in the water too; notes, style
      // and levers push him back (collide, style, flipSwitch).
      this.addMeter(this.creep * dt);
      if (h.state === "run") {
        this.collide();
        // Pushed against a wall on his feet. A climb along its face in the
        // air (a jump that may yet clear it) is no push: it holds the count,
        // which only getting past the wall resets.
        const pushed = h.blocked && !!h.ground;
        if (pushed) this.addMeter(CONFIG.meterWall * dt);
        if (h.power?.kind === "washboard") this.addMeter(-CONFIG.meterDash * dt);
        // Held up by a wall: the combo ends after comboBlocked, and a pin
        // of pinFallTime counts as a fall (wading on a sand bar, he climbs
        // out instead: the shallows never cost a fall).
        this.blockT = !h.blocked ? 0 : pushed ? this.blockT + dt : this.blockT;
        if (this.combo > 0 && this.blockT > CONFIG.comboBlocked) this.endCombo("blocked");
        if (h.ground && h.ground.type !== "sand") this.climbed = false;
        if (this.blockT >= CONFIG.pinFallTime) {
          if (h.ground?.type === "sand" && !this.climbed) this.climbOut();
          else this.pinFall();
        }
        this.dodges();
        if (!this.reelSeen) this.seeReel();
      }
      this.comboT += dt;
      if (this.combo > 0 && this.comboT >= CONFIG.comboTimeout) this.endCombo("timeout");
    }
    // Levers after he has moved: a lever's label lights exactly while a
    // whistle now would pull it.
    for (const s of L.switches) s.update(dt, this);

    // Tutorial cards. A held jump or bounce is the "hold" a card teaches.
    for (const hint of L.hints) {
      if (!hint.shown && h.x >= hint.x) {
        hint.shown = true;
        this.showHint(hint.text, hint.desktop, hint.teach);
      }
    }
    if (this.hint) {
      if (h.holdOn && h.holding && h.holdT >= CONFIG.hintHold) this.taught("hold");
      this.hint.t += dt;
      if (this.hint.t > this.hint.end) this.hint = null;
    }

    // Win and lose.
    if (this.state === "play") {
      if (this.meter >= 100) {
        this.state = "caught";
        this.endT = 0;
        if (h.state === "splash") this.respawn();
        h.swing = null;
        h.state = "caught";
        this.hooks.sfx("toot");
        this.hooks.haptic("error");
        this.boat.toot();
      } else if (h.x >= L.landing.x && h.ground) {
        this.state = "won";
        this.endT = 0;
        h.state = "won";
        this.hooks.haptic("success");
      }
    } else if (this.state === "won" || this.state === "caught") {
      this.endT += dt;
      if (this.state === "caught") {
        // The Captain surges forward to scoop the hero up.
        const heroScreen = h.x - this.camX;
        this.boat.extra = Math.min(heroScreen + 60 - CONFIG.boatBowMax, this.boat.extra + dt * 260);
      }
      if (this.endT > 1.8) {
        const result = this.result();
        this.state = "done";
        if (result.won) this.hooks.win(result);
        else this.hooks.lose(result);
      }
    }

    // Record the run for ghost replays.
    if (this.state === "play") {
      this.recT += dt;
      if (this.recT >= 0.05) {
        this.recT -= 0.05;
        this.record.push(Math.round(h.x), Math.round(h.y), POSES.indexOf(this.heroPose()));
      }
    }

    // Camera keeps the hero a third of the way in.
    const target = Math.max(0, h.x - W * CONFIG.cameraLead);
    if (h.state !== "splash") this.camX += (target - this.camX) * Math.min(1, dt * 8);

    this.boat.update(dt, this.meter, this.time, this.beat);
    // The music clock: one step on (it ran through this step at musicT).
    this.setMusicTime(this.musicT + dt);
  }

  // An on-beat landing is a style event; an off-beat one does not end the combo.
  landedOnBeat(hero) {
    if (this.onBeat()) {
      this.style("♪ ON BEAT");
      this.hooks.sfx("beat");
      this.hooks.haptic("medium");
    }
  }

  // DODGE: an awake ghost that, at some moment of the pass, overlapped the
  // box he would have had running upright on the surface below him, while
  // he slid or was in the air, and that he then got past without touching
  // it. Once per ghost; a stunned one never counts. (A touch is marked in
  // collide.)
  dodges() {
    const h = this.hero;
    const hw = CONFIG.heroHalfWidth;
    let floor = null;
    for (const c of this.level.critters) {
      if (c.type !== "ghost" || c.dodge < 0 || Math.abs(c.x - h.x) > 400) continue;
      if (c.stun > 0) {
        c.dodge = -1;
      } else if (c.x + c.r < h.x - hw) {
        if (c.dodge > 0) this.style("DODGE!");
        c.dodge = -1;
      } else if (c.dodge === 0 && (h.sliding || !h.ground)) {
        floor ??= this.floorBelow(h);
        const px = Math.max(h.x - hw, Math.min(c.x, h.x + hw));
        const py = Math.max(floor - CONFIG.heroHeight, Math.min(c.cy, floor));
        if (Math.hypot(px - c.x, py - c.cy) <= c.r - 2) c.dodge = 1;
      }
    }
  }

  // The top of what is under him: what he stands on, else the highest
  // solid surface below his feet, else the water.
  floorBelow(h) {
    if (h.ground) return h.ground.y;
    const hw = CONFIG.heroHalfWidth;
    let top = CONFIG.waterY;
    for (const p of this.level.platforms) {
      if (!p.solid || p.type === "spring" || p.type === "balloon") continue;
      if (p.x < h.x + hw && p.x + p.w > h.x - hw && p.y >= h.y - 1 && p.y < top) top = p.y;
    }
    return top;
  }

  // The hidden reel has come into the view (a coaching counter).
  seeReel() {
    for (const k of this.level.reels) {
      if (k.taken || (k.x > this.camX + 40 && k.x < this.camX + W - 60)) this.reelSeen = true;
    }
  }

  fell() {
    const h = this.hero;
    // Fall words keep their height near the water, behind his back.
    const fallWordX = h.x - (h.power ? 124 : 84) * CONFIG.heroScale;
    // The tuba blows a bubble that floats you back to safety, once.
    if (h.power?.kind === "tuba") {
      h.power = null;
      this.hooks.sfx("bubble");
      this.fx.pop(fallWordX, CONFIG.waterY - 120, "SAVED BY THE TUBA!", "right");
      this.respawn(true);
      return;
    }
    h.state = "splash";
    h.stateT = 0;
    h.vy = 0;
    h.ground = null;
    h.swing = null;
    h.sliding = false;
    h.diving = false;
    this.falls++;
    this.endCombo("fall");
    this.addMeter(CONFIG.meterFall);
    const fall = this.theme.fall;
    if (fall.fx === "splash") this.fx.splash(h.x, 1.2);
    else this.fx.dust(h.x, CONFIG.waterY);
    this.fx.pop(fallWordX, CONFIG.waterY - 120, fall.text, "right");
    this.hooks.sfx(fall.fx === "splash" ? "splash" : "hit");
    this.hooks.haptic("heavy");
    this.boat.toot();
    this.hooks.sfx("toot");
  }

  // Pinned against a full solid for pinFallTime: it counts as a fall (the
  // tuba saves it, as it would a spill). He is put back with the usual
  // run-in, and a breakable wall that pinned him is broken, so the way on
  // is open.
  pinFall() {
    const h = this.hero;
    const p = this.pinnedBy;
    this.fx.dust(h.x, h.y, 1.6);
    if (h.power?.kind === "tuba") {
      h.power = null;
      this.hooks.sfx("bubble");
      this.respawn(true);
      this.heroPop("SAVED BY THE TUBA!");
    } else {
      this.falls++;
      this.pins++;
      this.endCombo("fall");
      this.addMeter(CONFIG.meterFall);
      this.respawn();
      this.heroPop("STUCK!");
      this.hooks.sfx("hit");
      this.hooks.haptic("heavy");
      this.boat.toot();
      this.hooks.sfx("toot");
    }
    // The whole wall: the crate that pinned him and the breakable crates
    // stacked with it.
    if (p && p.breakable) {
      for (const q of this.level.platforms) {
        if (q.breakable && !q.broken && q.x < p.x + p.w && q.x + q.w > p.x) this.smash(q);
      }
    }
  }

  // Pinned against the ledge at the end of the shallows: he hops out by
  // himself, as a tap from the sand would (no fall, no penalty but the push).
  // Should that hop not get him out, the next pin there is a fall.
  climbOut() {
    const h = this.hero;
    this.blockT = 0;
    this.climbed = true;
    startJump(h, { jump: () => this.hooks.sfx("jump") }, h.ground.jumpVelocity ?? CONFIG.jumpVelocity);
    this.fx.splash(h.x, 0.5);
  }

  collide() {
    const h = this.hero;
    const r = heroRect(h);
    const near = (x, y, pad) => x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;
    // Notes.
    // Notes push the Captain back (prize-chord notes more); taking a whole
    // chord is an ENCORE.
    const B = CONFIG.boss;
    for (const n of this.level.notes) {
      if (n.collected) continue;
      if (n.x > r.x - 16 && n.x < r.x + r.w + 16 && n.y > r.y - 16 && n.y < r.y + r.h + 10) {
        n.collected = true;
        this.notes++;
        if (n.prize) this.addMeter(-(this.boss ? B.prize : CONFIG.meterPrize));
        else this.addMeter(-(this.boss ? B.note : CONFIG.meterNote));
        this.fx.sparkle(n.x, n.y);
        this.hooks.sfx("note");
        if (n.prize && ++this.chordGot[n.chord] === this.level.chordSize[n.chord]) {
          this.encoresTaken++;
          this.heroPop("ENCORE!");
          this.hooks.sfx("encore");
        }
      }
    }
    // Instrument power-ups.
    for (const p of this.level.powers) {
      if (p.taken || !near(p.x, p.y, 26)) continue;
      p.taken = true;
      h.power = { kind: p.kind, t: CONFIG.powerTime[p.kind], uses: p.kind === "drum" ? CONFIG.drumUses : 1 };
      this.hooks.sfx("power");
      this.hooks.haptic("success");
      this.fx.sparkle(p.x, p.y);
      this.fx.pop(p.x, p.y - 60, POWER_NAMES[p.kind]);
      const tip = POWER_TIPS[p.kind];
      if (tip) this.showHint(tip.text, tip.desktop);
    }
    // The hidden film reel.
    for (const k of this.level.reels) {
      if (k.taken || !near(k.x, k.y, 22)) continue;
      k.taken = true;
      this.reel = true;
      this.hooks.sfx("reel");
      this.hooks.haptic("success");
      this.fx.sparkle(k.x, k.y);
      this.fx.pop(k.x, k.y - 50, "FILM REEL!");
    }
    // Critters and ghosts. Coming down on a critter (falling, feet no lower
    // than stompReach below its middle, and not in the hop of a hurt) is a
    // stomp; any other touch of an awake one hurts, or puffs a practice one
    // (once a touch). Squashed and stunned ones never hurt.
    for (const c of this.level.critters) {
      if (c.squashed > 0) {
        c.touching = false;
        continue; // flat: harmless, and not stomped again until it pops up
      }
      const cx = Math.max(r.x, Math.min(c.x, r.x + r.w));
      const cy = Math.max(r.y, Math.min(c.cy, r.y + r.h));
      const d = Math.hypot(cx - c.x, cy - c.cy);
      const was = c.touching;
      c.touching = d <= c.r - 2;
      if (!c.touching) continue;
      if (c.type === "ghost") c.dodge = -1; // touched: no DODGE for this one
      if (h.power?.kind === "washboard" && c.stun <= 0) {
        c.whistled();
        this.fx.pop(c.x, c.cy - 50, "WHAM!");
        this.hooks.sfx("hit");
        continue;
      }
      if (c.type !== "ghost" && !h.ground && !h.swing && h.vy > 0 && h.hurtT <= 0 && h.y <= c.cy + CONFIG.stompReach) {
        this.stomp(c);
        continue;
      }
      if (c.stun > 0) continue;
      if (c.soft) {
        if (!was) this.practice(c);
      } else if (h.invuln <= 0) this.hurt();
    }
    // Low bars: everything above a bar's bottom edge is in the way, up to the
    // underside of what it hangs from (top). Touched standing or in the air:
    // a bonk (or a puff, for a practice bar).
    for (const b of this.level.bars) {
      const was = b.touching;
      b.touching = r.x + r.w > b.x && r.x < b.x + b.w && r.y < b.y && r.y + r.h > barTop(b);
      if (!b.touching) continue;
      if (b.soft) {
        if (!was) this.practice(b);
      } else if (h.invuln <= 0) this.bonk();
    }
  }

  // A practice piece (soft: true) was touched: it puffs, OOPS!, and the
  // combo ends; no hit, no meter, no knock-up, and star 3 is kept.
  practice(o) {
    o.puff = CONFIG.puffTime;
    this.oops++;
    this.endCombo("practice");
    this.heroPop("OOPS!");
    this.hooks.sfx("pop");
    this.hooks.haptic("light");
  }

  // Head first into a bar: a hit's penalty and invulnerability, BONK!. He is
  // not stopped: on the ground he is knocked down into a slide under it.
  bonk() {
    const h = this.hero;
    this.bonks++;
    this.endCombo("bonk");
    h.invuln = CONFIG.invulnerableTime;
    if (h.ground && !h.swing) {
      if (!h.sliding) startSlide(h);
    } else h.hurtT = Math.max(h.hurtT, CONFIG.bonkHurtTime);
    this.addMeter(CONFIG.meterHit);
    this.heroPop("BONK!");
    this.hooks.sfx("bonk");
    this.hooks.haptic("heavy");
    this.boat.toot();
    this.hooks.sfx("toot");
  }

  // Touched an awake critter or ghost: knocked up (unless a slide is keeping
  // him under something solid), the Captain gains.
  hurt() {
    const h = this.hero;
    this.hits++;
    this.endCombo("hit");
    h.invuln = CONFIG.invulnerableTime;
    h.hurtT = CONFIG.hurtTime;
    if (h.swing) h.swing = null;
    if (h.ground && !(h.sliding && !headroom(h, this.level.platforms, this.level.bars))) {
      h.ground = null;
      h.vy = -CONFIG.hurtHop;
    }
    this.addMeter(CONFIG.meterHit);
    this.heroPop("OUCH!");
    this.hooks.sfx("hit");
    this.hooks.haptic("heavy");
    this.boat.toot();
    this.hooks.sfx("toot");
  }

  respawn(saved = false) {
    const h = this.hero;
    const p = h.lastSafe; // long enough for the whole run-in (respawnRoom, see loadLevel)
    const lo = p.x + CONFIG.respawnInset;
    const hi = p.x + p.w - 60;
    // A little way back, so there is time to get ready for what he missed...
    const back = this.level.speedAt(h.safeX) * CONFIG.respawnLead;
    let x = lo > hi ? p.x + p.w / 2 : Math.max(lo, Math.min(h.safeX - back, hi));
    // ...but never inside anything standing on this ledge (crates, walls),
    // nor behind one he had already got past (a wall a springboard threw him
    // over: from a standing start he might not get over it again). Things
    // with no room for him between them count as one. Broken crates count
    // too: they come back below.
    const hw = CONFIG.heroHalfWidth;
    const cols = this.level.platforms
      .filter((q) => q !== p && (q.solid === "full" || q.breakable) && q.y < p.y && q.x < p.x + p.w && q.x + q.w > p.x)
      .concat(this.level.bars.filter((b) => b.y > p.y - CONFIG.heroHeight && barTop(b) < p.y && b.x < p.x + p.w && b.x + b.w > p.x))
      .map((q) => [q.x, q.x + q.w])
      .sort((a, b) => a[0] - b[0]);
    const groups = [];
    for (const [a, e] of cols) {
      const last = groups[groups.length - 1];
      if (last && a < last[1] + 2 * hw + 16) last[1] = Math.max(last[1], e);
      else groups.push([a, e]);
    }
    for (const [a, e] of groups) {
      if (e + hw <= h.safeX + 1) x = Math.max(x, e + hw + 8); // got past it: start past it
      else if (x + hw + 8 > a && x - hw - 8 < e) x = a - hw - 8; // not yet: start before it
    }
    // Popped barrels, crumbled ledges and balloons come back so the way
    // ahead is always passable, and the critters and ghosts up to
    // respawnReset screens ahead stand up again (awake, not flat, not puffed).
    for (const q of this.level.platforms) {
      if (q.type === "barrel" && q.popped) {
        q.popped = false;
        q.solid = "top";
      }
      if (q.x > x - 200) q.reset?.();
    }
    const reach = x + CONFIG.respawnReset * W;
    for (const c of this.level.critters) {
      const cx = c.x0 ?? c.x;
      if (cx > x - 200 && cx < reach) c.reset?.();
    }
    for (const b of this.level.bars) if (b.x + b.w > x - 200 && b.x < reach) b.reset();
    h.blocked = false;
    this.blockT = 0;
    this.pinnedBy = null;
    this.climbed = false;
    h.x = x;
    h.y = p.y;
    h.vy = 0;
    h.boost = 0;
    h.swing = null;
    h.sliding = false;
    h.slideSwiped = false;
    h.diving = false;
    // Nothing from before the fall carries over: a press made just before it
    // must not jump him off the ledge on his first step.
    h.buffer = 0;
    h.springPress = false;
    h.coyote = 0;
    h.holding = false;
    h.holdOn = false;
    h.holdForce = false;
    h.pendT = -1;
    h.pendJump = false;
    h.slideBuf = 0;
    h.slideCD = 0;
    h.ground = p;
    h.state = "run";
    h.stateT = 0;
    h.invuln = CONFIG.respawnInvuln;
    h.squash = 0.7;
    if (saved) this.fx.bubble(h.x, h.y - 50);
  }

  // Stars: 1 for the landing; 2 for notes collected (alt ones too) at least
  // 0.8 x par (the style bonus never counts); 3 for no fall, hit or bonk
  // (practice touches do not count). notes: the notes collected; score: those
  // plus the style bonus (what a best run is ranked by and submitted as).
  result() {
    const won = this.state === "won" || (this.state === "done" && this.hero.state === "won");
    const par = this.par;
    const ratio = par ? Math.min(this.notes, par) / par : 1;
    const noteStar = this.notes * 5 >= par * 4;
    const clean = this.falls === 0 && this.hits === 0 && this.bonks === 0;
    const stars = won ? 1 + (noteStar ? 1 : 0) + (clean ? 1 : 0) : 0;
    return {
      won,
      stars,
      notes: this.notes,
      score: this.notes + this.bonus,
      collected: this.notes,
      par,
      bonus: this.bonus,
      bestCombo: this.bestCombo,
      styleEvents: this.styleEvents,
      comboBrokeAtFt: this.comboBrokeAtFt,
      comboBrokeBy: this.comboBrokeBy,
      stomps: this.stomps,
      slides: this.slides,
      dives: this.dives,
      bounces: this.bounces,
      falls: this.falls,
      pins: this.pins,
      hits: this.hits,
      bonks: this.bonks,
      oops: this.oops,
      totalNotes: this.totalNotes,
      ratio,
      noteStar,
      clean,
      encoresTaken: this.encoresTaken,
      encoresOffered: this.encoresOffered,
      reelSeen: this.reelSeen || this.reel,
      reelTaken: this.reel,
      meter: Math.round(this.meter * 10) / 10,
      meterPeak: Math.round(this.meterPeak * 10) / 10,
      reel: this.reel,
      distanceFt: this.distanceFt,
      progress: Math.min(1, this.hero.x / this.level.landing.x),
      timeSec: Math.round(this.runTime * 10) / 10,
      ghost: won ? this.record.slice() : null,
    };
  }

  heroPose() {
    const h = this.hero;
    if (h.state === "caught") return "caught";
    if (h.state === "won") return h.speed > 20 ? "run" : "dance";
    if (h.sliding) return "slide"; // even when hurt: he is still under whatever kept him low
    if (h.hurtT > 0) return "hurt";
    if (h.state === "splash") return "fall";
    if (h.swing) return "swing";
    if (h.ground) return "run";
    if (h.diving) return "dive";
    return h.vy < 0 ? "jump" : "fall";
  }

  draw(ctx) {
    const cam = Math.round(this.camX * 2) / 2;
    const L = this.level;
    const left = cam - 200;
    const right = cam + W + 200;
    const vis = (x, w = 0) => x + w > left && x < right;
    this.theme.drawBackground(ctx, cam, this);

    ctx.save();
    ctx.translate(-cam, 0);
    for (const d of L.decos) if (vis(d.x - 60, d.w + 60)) d.draw(ctx, this);
    for (const s of L.shallows) if (vis(s.x - 20, s.w + 40)) s.draw(ctx, this);
    for (const p of L.platforms) if (vis(p.x, p.w)) p.draw(ctx, this);
    for (const b of L.bars) if (vis(b.x - 10, b.w + 20)) b.draw(ctx, this);
    for (const k of L.hooks) if (vis(k.x - 40, 80)) k.draw(ctx, this);
    for (const s of L.switches) if (vis(s.x - 40, 80)) s.draw(ctx, this);
    for (const n of L.notes) if (vis(n.x)) n.draw(ctx, this);
    for (const p of L.powers) if (vis(p.x - 40, 80)) p.draw(ctx, this);
    for (const k of L.reels) if (vis(k.x - 30, 60)) k.draw(ctx, this);
    for (const c of L.critters) if (vis(c.x - 40, 80)) c.draw(ctx, this);
    ctx.restore();

    this.boat.draw(ctx, this);

    ctx.save();
    ctx.translate(-cam, 0);
    this.drawGhost(ctx);
    const h = this.hero;
    const flicker = h.invuln > 0 && h.state === "run" && Math.floor(this.time * 14) % 2 === 0;
    if (!flicker) {
      let y = h.y;
      if (h.state === "splash") y = CONFIG.waterY + CONFIG.drownDepth + h.stateT * 120;
      const reach = h.swing ? { dx: h.swing.hook.x - h.x, dy: h.swing.hook.y - h.y } : null;
      drawHero(ctx, {
        x: h.x,
        y,
        pose: this.heroPose(),
        t: this.time,
        phase: h.phase,
        squash: h.squash,
        whistle: h.whistleT > 0 ? 1 : 0,
        scale: CONFIG.heroScale,
        beat: this.beat,
        shadow: !!h.ground,
        reach,
        speed: h.speed,
        dash: h.power?.kind === "washboard" && h.state === "run",
      });
      if (h.power && h.state === "run") {
        // The instrument floats beside him while it lasts.
        const blink = h.power.t < 2 && Math.floor(this.time * 8) % 2 === 0;
        if (!blink) instrument(ctx, h.power.kind, h.x - 78, h.y - 150 + Math.sin(this.time * 6) * 4, 0.85);
        if (h.gliding) this.fx.glideTrail(h.x, h.y - 100);
      }
      if (h.sliding && h.state === "run") this.fx.slideTrail(h.x - 40, h.y);
    }
    this.fx.draw(ctx);
    ctx.restore();

    this.theme.drawForeground(ctx, cam, this);
    drawPaperFinish(ctx);
  }

  // A flickering film-ghost of your best run, if one was loaded.
  drawGhost(ctx) {
    const g = this.ghostRun;
    if (!g || this.state !== "play") return;
    const i = Math.min(Math.floor(this.runTime / 0.05), g.length / 3 - 1) * 3;
    if (i < 0) return;
    ctx.save();
    ctx.globalAlpha = 0.28 + Math.random() * 0.08;
    drawHero(ctx, {
      x: g[i],
      y: g[i + 1],
      pose: POSES[g[i + 2]] ?? "run",
      t: this.time,
      phase: g[i] * CONFIG.strideRate, // as far as it has run
      scale: CONFIG.heroScale,
      shadow: false,
      speed: this.level.speedAt(g[i]),
    });
    ctx.restore();
  }
}
