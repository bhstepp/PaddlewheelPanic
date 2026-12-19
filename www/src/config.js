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
  respawnLead: 0.6,     // after a fall, respawn this many seconds of running before the last safe spot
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

  // Input.
  swipeMinPx: 60,
  swipeMaxMs: 250,
  tapCommitMs: 65,      // a touch becomes a jump after this long unless it looks like a swipe
  swipeSuspectPx: 16,

  // Whistle and critters.
  whistleCooldown: 1.5,
  whistleRangeAhead: 430,
  whistleRangeBehind: 80,
  critterStun: 2,
  critterBounceVelocity: 1200, // ~195 px high before any hold
  critterRadius: 24,

  // Swinging from hooks (hold to grab, release to fling).
  hookGrip: 69,         // the raised hand's height above the feet, at heroScale 1
  hookReach: 200,
  hookMinLength: 100,
  hookMaxLength: 190,
  hookMinOmega: 2.6,
  hookSwingSpeed: 1150, // px/s at the bottom of every swing, at least (so each swing flings the same)
  hookPump: 0,
  hookAutoRelease: 0.9, // rad past the vertical: a swing held to the end lets go here, flinging forward
  hookMaxTime: 2.4,
  boostDecay: 0.6,

  // Springs, balloons and crumbling ledges.
  springVelocity: 1400,  // ~266 px high before any hold
  balloonVelocity: 1150, // ~180 px high before any hold
  crumbleDelay: 0.42,   // s after landing: a crumbling ledge drops about as he hops off it
  barrelBobFreq: 2.4,   // rad/s of a barrel's bob
  barrelMaxSpeed: 470,  // px/s: a barrel row is played no faster (past it, barrels are too narrow to hop fairly)
  balloonGrace: 10,     // px either side of a balloon's body that still catch his feet (his big shoes)

  // Instrument power-ups.
  powerTime: { trombone: 5, drum: 12, tuba: 20, washboard: 2.4 }, // the glide and the dash run out on their own chunk's far ledge
  drumUses: 3,
  drumRadius: 640,
  dashMultiplier: 1.35,
  glideGravity: 0.11,   // x gravity: about the old glide's 384 px/s2
  glideMaxFall: 130,

  // Rhythm combo: chained on-beat landings.
  comboMax: 8,

  // Boss chase levels: the Captain gains steadily; switches knock him back.
  // meterRise: %/s, so a clean run with no lever pulled ends near 80-90.
  boss: { meterStart: 30, meterRise: 1.15, switchKnock: 25 },

  // Captain meter (percent).
  meterStart: 20,
  meterDrainPerSec: 1.2,
  meterHit: 25,
  meterFall: 35,
  invulnerableTime: 1.3,
  splashTime: 0.9,

  // Steamboat placement (screen x of the bow). At 100 the bow reaches the
  // hero, who stands at width x cameraLead (358 px).
  boatBowMin: 150,
  boatBowMax: 402,

  // Music and beat bonus.
  bpm: 120,
  beatWindow: 0.09,

  // Film effects, toggle for performance testing.
  film: {
    grain: true,
    scratches: true,
    flicker: true,
    vignette: true,
  },
};
