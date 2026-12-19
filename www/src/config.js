// Every tunable number lives here.
export const CONFIG = {
  // Logical resolution; all game coordinates use this space.
  width: 1280,
  height: 720,
  dprCap: 3,

  // Fixed physics step and loop safety.
  step: 1 / 120,
  maxFrame: 0.1,

  // World geometry.
  waterY: 600,          // river surface
  drownDepth: 40,       // how far below the surface before the splash triggers
  cameraLead: 0.28,     // hero sits this far in from the left edge, to see further ahead

  // Hero running. Run speed is a per-level profile, def.speed = [start, end]
  // in px/s; a level without one uses its zone's default. Every chunk of a
  // level runs at one speed (ramping with a smoothstep across the level) and
  // the speed blends over the last speedBlend px before a chunk begins.
  zoneSpeed: {
    river: [380, 450],
    mountains: [410, 480],
    haunted: [420, 490],
    studio: [440, 510],
    park: [460, 540],
  },
  chaseSpeedBonus: 20,  // chase levels (x-3) end this much faster than their zone
  speedBlend: 240,
  heroHalfWidth: 18,
  heroHeight: 88,
  heroScale: 1.0,
  heroArtHeight: 200,   // drawn height, cap included, at heroScale 1 (the hint card keeps clear of it)
  strideRate: 1 / 11.5, // run-cycle radians per pixel (the hero art gears its steps to distance)
  pxPerFt: 18,          // distance shown in feet
  respawnLead: 0.8,     // after a fall, respawn this many seconds of running before the last safe spot
  respawnInset: 30,     // ...at least this far onto the ledge: a ledge shorter than respawnInset + respawnLead x speed is no respawn point
  respawnReset: 2,      // ...and every critter and ghost up to this many screens ahead stands up again
  respawnInvuln: 1.5,   // s he cannot be hurt after a respawn
  pinFallTime: 0.8,     // s pushed against a full solid on his feet: counted as a fall (and a respawn). A climb
                        // along the face in the air holds the count (the jump may yet clear it); getting
                        // past resets it. Wading on a sand bar he climbs out by himself instead (shallows)
  winBrake: 700,        // px/s2: how hard he slows down past the landing flag

  // Jumping: a tap hops ~0.48 s / 104 px high, a full hold ~0.72 s / 212 px.
  gravity: 3600,
  jumpVelocity: 880,
  jumpHoldMax: 0.21,    // seconds of extra lift while holding
  jumpHoldGravity: 0.32,// gravity multiplier while holding
  maxFallSpeed: 1700,
  coyoteTime: 0.09,
  jumpBuffer: 0.12,
  hurtHop: 515,         // upward kick when hurt on the ground (~37 px)
  hurtTime: 0.45,       // s after a hit before he can stomp again (the hurt pose)
  bonkHurtTime: 0.3,    // ...after a bonk in the air

  // Input. A swipe is a move of at least swipeMinPx within swipeMaxMs, or a
  // fast flick of at least flickMinPx within flickMaxMs (a short flick, or
  // one that runs off the edge of the glass), found in a sliding window so a
  // flick also works in the middle of a held touch. Distances in CSS px.
  swipeMinPx: 60,
  swipeMaxMs: 250,
  flickMinPx: 30,       // half a swipe, at 0.5 px/ms or faster: a tap's wobble stays under swipeSuspectPx
  flickMaxMs: 60,
  tapCommitMs: 65,      // a touch becomes a jump after this long unless it looks like a swipe
  swipeSuspectPx: 16,   // ...it looks like one once it has moved this far up or down
  swipeSuspectMaxMs: 120, // ...and then still becomes a jump after this long at most

  // Swipe down: a slide on the ground, a dive in the air.
  slideTime: 0.55,      // s of sliding with the low box (longer while anything solid is overhead)
  slideHeight: 44,      // the hero's box while sliding (px tall)
  slideCooldown: 0.1,   // s after a slide ends before the next can start
  slideBuffer: 0.12,    // a swipe down in that cooldown is kept this long: it slides when the cooldown ends
                        // (dives if he has left the ground). One during a swiped slide starts its time again
  diveVelocity: 1500,   // px/s down, at least, when he dives
  diveBuffer: 0.15,     // a slide younger than this that runs off an edge becomes a dive
  springCatch: 0.15,    // s: a grounded press this close to a run-onto spring is kept for it, not jumped

  // Whistle and critters.
  whistleCooldown: 1.5,
  whistleRangeAhead: 430,
  whistleRangeBehind: 80,
  critterStun: 2,
  critterBounceVelocity: 1200, // ~195 px high before any hold: a stunned critter's super bounce (BOING)
  critterRadius: 24,
  critterSquashTime: 3, // s a stomped critter lies flat (harmless) before it pops back up
  stompVelocity: 960,   // ~124 px high before any hold
  stompReach: 8,        // a stomp: falling, feet at most this far below the critter's centre on contact
  slamBoost: 1.15,      // a stomp at the end of a dive bounces this much harder (SLAM)
  // A bounce gets the full hold if the jump input goes down within this long
  // after contact (the speed lost meanwhile is made up at once).
  holdGraceSpring: 0.15, // springs and balloons
  holdGraceStomp: 0.1,   // stomps, SLAMs and BOINGs

  // Swinging from hooks (hold to grab, release to fling).
  hookGlint: 900,       // a hook glints from this far ahead of the hero
  hookGrip: 69,         // the raised hand's height above the feet, at heroScale 1
  hookReach: 200,
  hookMinLength: 100,
  hookMaxLength: 190,
  hookMinOmega: 2.6,
  hookSwingSpeed: 1150, // px/s at the bottom of every swing, at least (so each swing flings the same)
  hookPump: 0,
  hookAutoRelease: 0.9, // rad past the vertical: a swing held to the end lets go here, flinging forward
  hookMaxTime: 2.4,
  hookRegrab: 0.35,     // s after leaving a hook (fling, drop or landing) before he can catch one again
  boostDecay: 0.6,

  // Springs, balloons and crumbling ledges.
  springVelocity: 1400,  // ~266 px high before any hold
  balloonVelocity: 1150, // ~180 px high before any hold
  crumbleDelay: 0.42,   // s after landing: a crumbling ledge drops about as he hops off it
  barrelMaxSpeed: 470,  // px/s: a barrel row is played no faster (past it, barrels are too narrow to hop fairly)
  balloonGrace: 10,     // px either side of a balloon's body that still catch his feet (his big shoes)

  // Movers keep time with the song (the music clock, game.beatCount): one
  // cycle every this many beats, from each mover's phaseBeats. Raft drift
  // and lift travel are set per piece; bobs are these.
  moverBeats: { lift: 8, raft: 8, barrel: 4, balloon: 2, ghost: 2 },
  balloonBob: 8,        // px up and down
  ghostBob: 10,         // px up and down (ghosts stay put sideways unless a piece sets a range)
  // Beat floors (beat platforms) are gone for beatGap beats once a bar, and
  // tremble for the beatTremble beats before that (the builder centres the
  // gap on the middle of a tap hop taken on the bar's last beat).
  beatGap: 0.5,
  beatTremble: 0.5,

  // Shelves, bars, shallows, levers and practice pieces.
  barClearance: 54,     // a bar's bottom edge sits this far above the floor unless placed (the slide box is 44)
  // The sand bar under shallows lies this far under the water line (the art
  // contract; each Shallows carries it as `depth`). The 520 dock top is 110 px
  // over it, more than a tap's 104 px hop, so a jump off the sand (he kicks
  // off the firm bar) leaves at sandJumpVelocity: a tap rises about 121 px and
  // clears the dock top by 11 px.
  shallowsDepth: 30,
  sandJumpVelocity: 950,
  puffTime: 0.6,        // s a practice piece (soft: true) shows its puff after a touch
  leverRangeAhead: 550, // a lever answers a whistle from this far before it (and whistleRangeBehind past it)
  leverRaised: 40,      // a lever this far or more above the floor under it is a raised lever:
  leverReach: 40,       // ...it answers only a grounded hero whose feet are within this of its base
  ghostHeights: { low: 40, high: 96, ceiling: 180 }, // a ghost's height class: the nearest of these (px of its middle over the floor)

  // Instrument power-ups.
  powerTime: { trombone: 5, drum: 12, tuba: 20, washboard: 2.4 }, // the glide and the dash run out on their own chunk's far ledge
  drumUses: 3,
  drumRadius: 640,
  dashMultiplier: 1.35,
  glideGravity: 0.11,   // x gravity: about the old glide's 384 px/s2
  glideMaxFall: 130,

  // Style combo. Style events: an on-beat landing, STOMP, SLAM, BOING, a
  // spring or balloon bounce, a hook fling after flingStyle s on the hook, a
  // barrel popped by a whistle, a DODGE. Each one: combo + 1 (up to
  // comboMax), bonus + combo. It ends on a hit, a bonk, a fall, a practice
  // touch, comboBlocked s against a wall, or comboTimeout s with no event.
  comboMax: 8,
  comboTimeout: 5,
  comboBlocked: 0.15,
  flingStyle: 0.25,

  // Captain meter (percent). He catches the hero at 100; below 0 the lead
  // banks, down to meterFloor. It creeps up by the level's creep (%/s: the
  // zone's, or def.creep); notes, style events and levers push it back.
  meterStart: 20,
  meterFloor: -20,
  creep: { river: 0.25, mountains: 0.35, haunted: 0.4, studio: 0.45, park: 0.5 },
  meterNote: 0.5,       // per note
  meterPrize: 1,        // per prize-chord note
  meterStyle: 1,        // per style event
  meterHit: 18,         // a hit or a bonk
  meterFall: 24,        // a fall (or a pin)
  meterWall: 12,        // per s pushed against a wall
  meterDash: 2,         // per s of washboard dash (taken off)
  // Chase levels (x-3) instead: a lever pulls `lever` off (def.lever
  // overrides), and the relief of notes, prize notes and style events is
  // smaller. creep: def.creep overrides.
  boss: { meterStart: 30, creep: 2, lever: 35, note: 0.2, prize: 0.6, style: 0.5 },
  invulnerableTime: 1.3,
  splashTime: 0.9,

  // Steamboat placement (screen x of the bow). At 100 the bow reaches the
  // hero, who stands at width x cameraLead (358 px); at 0 it is at
  // boatBowMin; at the meter floor it has dropped back off screen.
  boatBowMin: 150,
  boatBowMax: 402,
  boatBowFloor: -90,

  // Music and beat bonus. The music clock is the game's own: it runs with the
  // physics steps (never stopped by a hit-stop) from the start offset a run
  // is given, and the song is kept on it (audio.follow).
  bpm: 120,
  beatWindow: 0.09,
  musicSlack: 0.04,     // s: the song is moved onto the game's music clock once it drifts further than this

  // Tutorial cards. A card stays hintTime s; one that teaches an input
  // (teach: tap, hold, whistle, slide, dive or hook) stays until that input
  // is made, hintMax s at most, then fades out over hintFade s.
  hintTime: 3.2,
  hintMax: 5,
  hintFade: 0.25,
  hintHold: 0.12,       // a jump or bounce held this long is the "hold" a card teaches

  // Film effects, toggle for performance testing.
  film: {
    grain: true,
    scratches: true,
    flicker: true,
    vignette: true,
  },
};
