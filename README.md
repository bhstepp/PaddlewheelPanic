# Paddlewheel Panic

A side-scrolling auto-runner set in 1928. Our deckhand hero has jumped ship, and the steamboat Captain is chasing him on a journey through five zones. Tap to jump, swipe up to whistle, swipe down to slide or dive, and reach each landing before the Captain catches up.

## The journey

Fifteen levels in five zones. Each zone has its own hand-drawn scenery, an original song, a new trick to learn, and a vehicle for the Captain. The third level of every zone is a chase in which the Captain never lets up.

| Zone | Levels | New here | The Captain rides |
|---|---|---|---|
| The River | 1-1 The Levee · 1-2 Cargo Run · 1-3 Paddlewheel Pursuit | barrels, rafts, river critters | his steamboat |
| Switchback Mountains | 2-1 Foothill Trail · 2-2 Mine Shaft · 2-3 Runaway Cart | rope swings, crumbling ledges, mine lifts | a runaway mine cart |
| Creaky Manor | 3-1 The Front Hall · 3-2 The Long Gallery · 3-3 Phantom Express | ghosts, chandelier swings | a phantom train |
| Inkwell Studio | 4-1 Pencil Test · 4-2 Ink & Paint · 4-3 Roller Rampage | paint steps that blink on the beat, springboards | a steam paint roller |
| Jubilee Pier | 5-1 The Midway · 5-2 Under the Big Top · 5-3 The Grand Finale | balloons, trapezes | a roller-coaster car |

## Play

| Action | Touch | Desktop |
|---|---|---|
| Jump | Tap anywhere | Space or click |
| Higher jump | Hold the tap | Hold Space |
| Grab a hook, rope or trapeze | Keep holding as you jump past it; let go to fling, or hold on and the swing lets go at the top | Hold Space |
| Whistle (stuns critters and ghosts, pops barrels, pulls levers) | Swipe up | W or Up arrow |
| Slide (on the ground) or dive (in the air); let go of a hook | Swipe down | S or Down arrow |
| Pause | Pause button, top right | Escape or P |

A short, quick flick counts as a swipe too, so a swipe down near the bottom of the screen still slides. With two thumbs, one can hold (a high jump, a hook, a glide) while the other swipes to whistle or dive; a tap with the second thumb is a new jump and ends the first thumb's hold, though a hook or a glide it holds goes on until it lets go. A swipe down during a slide starts the slide over, and one just after a slide is kept for the next.

- **Critters.** Land on one to squash it flat and bounce off (hold for a bigger bounce); dive onto one for a SLAM. Touching one from the side hurts.
- **Bars and shelves.** Low bars hang across the way: slide under them, or bump your head (BONK!) and get knocked down. A bar under a shelf hangs from it, so up on the shelf you run over it. Shelves are one-way: jump up through one from below and land on top.
- **Shallows.** Some water is only knee-deep: fall in and you wade on, then hop out onto a float or tap to jump up onto the next dock (the firm sand gives you a strong kick). Wait at the dock and you scramble out by yourself.
- **Walls.** Run into a wall and you push against it; jump or slide to get past. Pushed against one on your feet for 0.8 s, you are stuck and it counts as a fall (climbing up its face in a jump does not count).
- **Practice pieces.** Pale critters, ghosts and bars only puff when you touch them (OOPS!). They cost nothing, though they end a combo.
- **The Captain meter** (top right) creeps up a little all the time (not in the first level) and jumps when you are hit or bump a bar (18%), fall (24%) or push against a wall. Every note, prize chord and style move pushes him back, down to -20, a lead that drops him off the screen. At 100% the Captain catches you. In chase levels he creeps up fast; whistle at levers to send cargo crashing into him.
- **Style.** Landing on the beat, stomps, slams, bounces off springs and balloons, a hook fling after a good swing, popped barrels and dodged ghosts build a combo of up to ×8 for bonus points. A hit, bump, fall, wall, practice touch or five seconds without one ends it. The notes counter shows notes only; a run's score is its notes plus its style bonus, and the best score (stars first) is the one kept.
- **The beat.** Everything that moves keeps time with the zone's song: lifts and rafts sway over two bars, barrels bob once a bar, balloons and ghosts every two beats. Paint steps tremble for half a beat, then blink out for the last half beat of each bar, so be in the air then.
- **Prize chords.** Three stacked notes push the Captain back twice as far; take all three for an ENCORE.
- **Instruments.** Pick one up for a power: the trombone lets you hold to glide, the bass drum booms walls apart (swipe up), the tuba bubble saves you from one fall, and the washboard is a dash that nothing can stop.
- **Stars.** Reach the landing, collect 80% of the level's par notes (notes on the safe low road count too; style bonus does not), and finish without a spill, a hit or a bump.

## Between runs

- **Film reels.** Every level hides one. Each reel you find shows that level's lobby card in the **projection booth**. Five reels unlock the Nickelodeon film look and ten unlock the Iris look. The booth's **jukebox** plays the song of any zone you've reached.
- **Daily matinee.** A new course every day, the same for everyone, built from the zones you've unlocked.
- **Ghost replays.** Your best run of each level, and of today's matinee, races alongside you as a flickering film ghost.

On iPhone, turn the phone sideways. The game respects the silent switch where Safari supports it.

## Run locally

ES modules don't load from `file://`, so serve the `www/` folder:

```sh
python3 -m http.server --directory www 8000
```

Then open <http://localhost:8000>. There's no build step and nothing to install.

## Deploy to GitHub Pages

Every push to `main` deploys `www/` using `.github/workflows/pages.yml`.

One-time setup: in the repo's **Settings → Pages**, set **Source** to **GitHub Actions**. The site will be at `https://<user>.github.io/<repo>/`. All asset paths are relative, so it works under that subpath.

## Project layout

```
www/                    everything that ships (also Capacitor's future webDir)
  index.html            page shell, viewport and home-screen settings
  manifest.webmanifest  fullscreen, landscape
  icons/                180, 192, 512 px icons, drawn by tools/make-icons.html
  styles.css
  src/
    main.js             boot, canvas scaling, screen flow, fixed-step loop
    config.js           every tunable number
    game.js             one run: rules, meter, combos, power-ups, rendering
    physics.js          running, jumping, swinging, collisions
    input.js            tap / hold / swipe up / swipe down, anywhere on the page, plus keys
    level.js            turns level data into entities
    levels/             one file per level (plain data) and chunks.js, the
                        building blocks that chunk-list levels are made from
    zones/              the five zones: names, songs, themes, level lists
    entities/           docks, crates, critters, mechanics (hooks, springs,
                        lifts, beat steps, balloons, ghosts, levers, reels,
                        instruments) and the Captain's vehicles
    art/                hero, palette, film effects, draw and ink helpers
    art/themes/         per-zone scenery, prop styles and vehicles
    music/songs.js      the five zone songs as note data
    screens/            map, intro and result cards, projection booth, daily
    fx.js               particles and pop-up text
    audio.js            Web Audio synth for songs and effects
    ui.js               title, HUD and pause
    storage.js          progress, reels, daily results, ghosts, settings
    platform.js         web vs native adapter (haptics, storage, Game Center)
tools/                  dev-only preview pages, the level checker and the
                        icon generator (serve from the repo root)
```

### Making levels

A level is a list of chunks, each with a difficulty from 0 to 1 and sometimes options (`levels/1-1.js`), or hand-placed objects. The chunks live in `levels/chunks.js` and are authored in time, not pixels: each chunk runs at one speed from the level's speed profile (`speed: [start, end]` in px/s, else its zone's default in `config.js`), and its gaps and spacings come from that speed, the zone song's tempo and jumps, bounces, glides and swings simulated with the game's own physics. After every landing the hero gets a moment of clear running before the next input is due, except inside rhythmic rows (hops a beat apart), which a chunk marks with `b.row()`. A chunk's last ledge runs on past its last landing. A tutorial card (`["hint", 0, { text, desktop, teach }]`) shows where the hero last comes down in the chunk before the one it introduces, and that chunk's run-in stretches (up to half a second) so its first input comes at least 1.2 s after the card; the card stays 3.2 s, or, with `teach` (tap, hold, whistle, slide, dive or hook), until that input is made (5 s at most). Beat helpers keep a chunk on the song: `b.beats(n)` and `b.pulse(min)` (whole or half beats, never under 0.45 s) space rhythmic rows, `b.notesJump(x, kind)` puts notes half a beat apart on the real path of a tap, full jump, stomp (`S`, `L`), bounce or `b.fling()` swing, `b.column` drops a column of notes down a fall or dive, and every beat floor of a chunk shares `b.beatClock()`. `b.MID` and `b.HIGH` are the tiers a full jump reaches and does not; `b.safe` marks a respawn stretch, and the build warns about any pit whose far side is more than 2.5 s past a respawn point (a ledge long enough for the 0.8 s respawn run-in: 30 px plus 0.8 s of running). Chunks place shelves and bars with `b.shelf` and `b.bar`, mark notes on the safe branch with `b.alt` (they count toward the note star but not par), lay prize chords with `b.prize` and name the branches of a fork with `b.goal`; the options `shallow`, `practice` and `pick` put shallows under a chunk's water, make its critters, ghosts and bars practice pieces, and choose the branch the bot's greedy pass takes. A level may set its own Captain `creep` (%/s) and, in a chase, what a `lever` is worth. Serve the repo root and open `tools/level-check.html` to have the planning bot play every level and a week of daily matinees, each at four music phases a quarter bar apart. Each one should be won; with `?gate=` it also checks the timing windows and the rest after every landing. Its other options (all listed in the page's header comment):

| option | what it adds |
|---|---|
| `?greedy=1` | the greedy pass: steered by the goal markers, it must win, take the reel and 90% of par, with windows of at least 130 ms (110 ms from zone 3); a phase that fails gets one second try that does not shift inputs for one more note, and the report says when that try was needed |
| `?collect=1` | the collector: the safe line, taking the most notes; reports the share of par |
| `?static=1` | the static checks on every level (spacing, cards, pits, chunk counts, variety); a report, not a gate |
| `?timeline=1` | a rhythm strip of each run, one character per 0.25 s, with the chunks and their start times |
| `?phases=1` | one music phase instead of four; `?pin=0` skips the pin test (presses made early into springs and walls) |
| `?rules=0` | skips the engine rule probes (`tools/rule-probes.js`, run by default): a dive roll ends at an edge with its coyote time, the dive buffer, a quick tap climbs out of the shallows (and with no tap he climbs out by himself), a touch's bounce hold counts from finger-down and a swipe adds none, a press that clears a wall is never a pin-fall, run-onto springs fire only on their own tier, a bar under a shelf hangs from it, a swipe down during or just after a slide is never lost, two thumbs (fingers, takeovers, short flicks, a hook held through a second thumb's whistle or tap), every respawn point on every course leaves the full 0.8 s run-in, and a quick tap climbs out of every sand bar on every course |
| `?noise=60` | every input up to 60 ms early or late |

`tools/chunk-bench.html` plays every chunk alone (`[start, chunk, landing]`) at difficulty 0, 0.5 and 1, at each zone's slowest and fastest speed, with the safe pass and, for chunks with goal markers, the greedy pass (`?chunk=stompRow,slideBars`, `?zone=park`).

`node tools/touch-check.cjs` (needs Playwright; serves the files itself) plays the real game with the browser's own touch events on a landscape phone, the part no bot can check: one thumb holding a hook or a high jump while the other whistles or taps, a whistle swipe right after a stomp, and a short quick flick down.

## Art and audio

All art is drawn in code with Canvas 2D vector paths, in a six-color grayscale palette with film grain, scratches, flicker and a vignette. The hero is the 1928 public-domain riverboat-deckhand design. The game doesn't use the character's name, and contains no later-era design elements, no studio branding, and no film audio.

The five zone songs (a rag, a hoedown, a waltz, a two-step and a calliope waltz) are original tunes synthesized live with the Web Audio API. There are no audio files.

## Toward iOS

The `www/` folder is ready to be wrapped with Capacitor (`webDir: "www"`). Haptics and Game Center hooks already go through `platform.js`, so the native build only needs to fill them in.
