// Level 1-1 · The Levee: the first lesson, in four parts. A warm-up teaches
// the jump, barrels teach the held jump, critters teach the whistle, and a
// final dash mixes rafts and stacked crates before the landing.
export default {
  id: "1-1",
  name: "The Levee",
  seed: 101,
  speed: [360, 430],
  creep: 0, // the first lesson: the Captain does not creep up at all
  chunks: [
    // 1. Warm-up: short gaps and a crate staircase.
    ["start"],
    ["hint", 0, { text: "TAP TO JUMP", desktop: "CLICK OR SPACE TO JUMP", teach: "tap", x: 120 }],
    ["warmup", 0.1],
    ["crateSteps", 0.2],

    // 2. Barrels: bobbing barrels over the water, held jumps between some.
    ["hint", 0, { text: "HOLD TO JUMP HIGHER", desktop: "HOLD SPACE TO JUMP HIGHER", teach: "hold" }],
    ["barrelRun", 0.1, { leap: true, count: 3 }],
    ["barrelRun", 0.3, { count: 4 }],
    ["barrelRun", 0.4, { leap: true, count: 4 }],

    // 3. Critters: one alone on a dock, then mixed with crates.
    ["hint", 0, { text: "SWIPE UP TO WHISTLE", desktop: "PRESS W OR UP TO WHISTLE", teach: "whistle" }],
    ["critterDock", 0.2],
    ["critterCrate", 0.3],
    ["reelBounce"],
    ["crateSteps", 0.5],
    ["critterDock", 0.6],

    // 4. Final dash: rafts, a crate pyramid, barrels, a last critter, rafts.
    ["raftHop", 0.3],
    ["crateStack", 0.4],
    ["barrelRun", 0.5, { count: 3 }],
    ["critterDock", 0.4],
    ["raftHop", 0.5],
  ],
};
