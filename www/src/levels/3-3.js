// Level 3-3 · Phantom Express: the Captain's ghost train thunders through the manor.
export default {
  id: "3-3",
  name: "Phantom Express",
  seed: 303,
  boss: true,
  creep: 2.1, // %/s: the lowest creep that still catches a perfect run with no lever
  chunks: [
    ["start"],
    ["hint", 0, { text: "SWIPE UP AT LEVERS TO SLOW THE CAPTAIN", desktop: "PRESS W AT LEVERS TO SLOW THE CAPTAIN" }],
    ["bossSwitch", 0.3],
    ["ghostHall", 0.6],
    ["hookChain", 0.6],
    ["bossSwitch", 0.5],
    ["crumbleRun", 0.8],
    ["tubaPickup"],
    ["reelSpring"],
    ["liftHop", 0.7],
    ["bossSwitch", 0.7],
    ["ghostHall", 0.9],
    ["hookChain", 0.9],
    ["bossSwitch", 0.9],
    ["critterCrate", 0.8],
  ],
};
