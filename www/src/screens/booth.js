// The projection booth: every film reel you find unlocks a lobby card for
// its level, the jukebox plays any zone song you have reached, and reels
// unlock new film filters for the whole game.
//
// One poster on the 56 px grid: a header (map button, title, reel count),
// then three groups, each under a ruled heading: FILM REELS (the shelf of
// fifteen reels beside the lobby card of the chosen one), JUKEBOX and
// FILM LOOK.
import { PALETTE as C, SERIF } from "../art/palette.js";
import { spacedText, roundRect } from "../art/draw.js";
import { CONFIG } from "../config.js";
import { ZONES } from "../zones/index.js";
import { levelDef } from "../levels/index.js";
import { SONGS } from "../music/songs.js";
import { FILTERS } from "../art/film.js";
import { noteGlyph } from "../art/draw.js";
import { button, inside, reelIcon, TAP_PAD, boldFrame, PAGE, fitLabel } from "./common.js";
import { isUnlocked, zoneVignette } from "./map.js";

const W = CONFIG.width;
const TAU = Math.PI * 2;

// One line of ballyhoo per lobby card.
const TAGLINES = {
  "1-1": "A deckhand's first day on the levee!",
  "1-2": "Barrels! Rafts! Cargo by the ton!",
  "1-3": "The Captain wants his boat back!",
  "2-1": "Swinging high above the timberline!",
  "2-2": "Down, down, down into the mine!",
  "2-3": "A runaway cart on a wobbly track!",
  "3-1": "Who's that rattling the chandeliers?",
  "3-2": "The portraits are watching you!",
  "3-3": "All aboard the phantom express!",
  "4-1": "Every stroke keeps time with the band!",
  "4-2": "Ink blots with a mind of their own!",
  "4-3": "Flattened flat by a steam roller!",
  "5-1": "Step right up, one and all!",
  "5-2": "The greatest little show on the pier!",
  "5-3": "One last ride on the big coaster!",
};
// Each zone's column label on the shelf (the map's names, shortened).
const SHORT = ["RIVER", "MOUNTAINS", "MANOR", "STUDIO", "PIER"];

// ---------------------------------------------------------------- layout

const M = 56; // page margin
const HEAD_Y = 67; // header centre line
const TOP = 112; // top of the reels group
const TILE_W = 100;
const TILE_H = 86;
const GAP = 10;
const SHELF_Y = 172;
const CARD = { x: 628, y: TOP, w: W - M - 628, h: SHELF_Y + 3 * TILE_H + 2 * GAP - TOP };
const PILL_W = 224;
const PILL_H = 46;
const JUKE_Y = 514;
const FILM_Y = 628;
const HEAD_GAP = 26; // from a group heading down to its pills

function cell(zi, li) {
  return { x: M + zi * (TILE_W + GAP), y: SHELF_Y + li * (TILE_H + GAP), w: TILE_W, h: TILE_H };
}

function songButton(i) {
  return { x: M + i * (PILL_W + 12), y: JUKE_Y, w: PILL_W, h: PILL_H };
}

function filterButton(i) {
  return { x: M + i * (PILL_W + 12), y: FILM_Y, w: PILL_W, h: PILL_H };
}

const BACK = { x: M, y: HEAD_Y - PILL_H / 2, w: 150, h: PILL_H };

// Every tap target, for test scripts.
export function boothLayout() {
  return {
    cells: ZONES.map((z, zi) => z.levels.map((_, li) => cell(zi, li))),
    songs: ZONES.map((_, i) => songButton(i)),
    filters: FILTERS.map((_, i) => filterButton(i)),
    back: BACK,
  };
}

// ---------------------------------------------------------------- drawing helpers

// A group heading: spaced capitals and a rule running to the group's edge,
// or to a note at its right end (a hint the player needs, so it is as
// readable as the heading, a step smaller).
function heading(ctx, text, x, y, right, note = "") {
  const w = spacedText(ctx, text, x, y, 18, 3, { color: C.silver, align: "left" });
  let end = right;
  if (note) {
    const nw = spacedText(ctx, note, right, y, 16, 2, { color: C.silver, align: "right" });
    end = right - nw - 16;
  }
  ctx.save();
  ctx.strokeStyle = C.slate;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x + w + 16, y + 1);
  ctx.lineTo(end, y + 1);
  ctx.stroke();
  ctx.restore();
}

function padlock(ctx, x, y, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - 6, y - 1);
  ctx.lineTo(x - 6, y - 6);
  ctx.arc(x, y - 6, 6, Math.PI, TAU);
  ctx.lineTo(x + 6, y - 1);
  ctx.stroke();
  roundRect(ctx, x - 9.5, y - 2, 19, 14, 3);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

// The lines `text` wraps into at maxW, in the context's current font.
function wrapLines(ctx, text, maxW) {
  const out = [];
  let line = "";
  for (const w of text.split(" ")) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      out.push(line);
      line = w;
    } else line = test;
  }
  if (line) out.push(line);
  return out;
}

// Centred lines of text wrapped to maxW; returns the y after the last line.
function wrap(ctx, text, cx, y, maxW, lh) {
  const words = text.split(" ");
  let line = "";
  let yy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, cx, yy);
      line = w;
      yy += lh;
    } else line = test;
  }
  if (line) ctx.fillText(line, cx, yy);
  return yy + lh;
}

// Notes popping out of the top edge of the playing song's pill, rising a
// little and shrinking away before they reach the JUKEBOX heading's rule.
function risingNotes(ctx, b, t) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x - 20, JUKE_Y - HEAD_GAP + 6, b.w + 40, HEAD_GAP + 20);
  ctx.clip();
  for (let k = 0; k < 2; k++) {
    const p = (t * 0.75 + k * 0.5) % 1;
    const size = 22 * Math.min(1, p / 0.12, (1 - p) / 0.4);
    if (size < 4) continue;
    const x = b.x + b.w - 68 + k * 30 + Math.sin(p * 5 + k * 2) * 2.5;
    noteGlyph(ctx, x, b.y + 4 - p * 12, size, C.paper, C.ink);
  }
  ctx.restore();
}

export function registerBooth(extras) {
  const { app } = extras;
  const { store, audio } = app;
  let selected = "1-1";
  let playing = null;
  let now = 0;
  let flash = null; // { key, until }: a pill shown pressed for a moment after a tap

  function zoneOpen(zi) {
    return isUnlocked(ZONES[zi].levels[0]);
  }

  function stopJukebox() {
    if (playing) audio.stopMusic();
    playing = null;
  }

  const pressed = (key) => flash && flash.key === key && now < flash.until;

  // The lobby card of the chosen reel: a printed card with the zone's
  // medallion, or a dark empty slot while the reel is still missing.
  function lobbyCard(ctx, id, t) {
    const { x, y, w, h } = CARD;
    const zi = Number(id[0]) - 1;
    const def = levelDef(id);
    const found = store.hasReel(id);
    ctx.save();
    if (!found) {
      roundRect(ctx, x, y, w, h, 12);
      ctx.fillStyle = C.charcoal;
      ctx.fill();
      ctx.setLineDash([12, 9]);
      ctx.strokeStyle = C.slate;
      ctx.lineWidth = 2.5;
      roundRect(ctx, x + 16, y + 16, w - 32, h - 32, 6);
      ctx.stroke();
      ctx.setLineDash([]);
      const open = isUnlocked(id);
      const cx = x + w / 2;
      // An empty reel slot.
      ctx.setLineDash([9, 7]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = C.ash;
      ctx.beginPath();
      ctx.arc(cx, y + 118, 46, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (open) spacedText(ctx, "?", cx, y + 120, 34, 0, { color: C.ash, italic: true });
      else padlock(ctx, cx, y + 116, C.ash);
      spacedText(ctx, open ? `REEL ${id} IS STILL MISSING` : `STOP ${id} IS STILL LOCKED`, cx, y + 214, 18, 3, { color: C.paper });
      ctx.font = `italic 20px ${SERIF}`;
      ctx.fillStyle = C.silver;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      wrap(ctx, open ? `Look high and low in \u201c${def.name}\u201d` : "Keep traveling along the river", cx, y + 254, w - 120, 28);
      ctx.restore();
      return;
    }
    // A printed lobby card.
    roundRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 4;
    roundRect(ctx, x + 12, y + 12, w - 24, h - 24, 6);
    ctx.stroke();
    ctx.lineWidth = 2;
    roundRect(ctx, x + 20, y + 20, w - 40, h - 40, 3);
    ctx.stroke();
    spacedText(ctx, "NOW SHOWING", x + w / 2, y + 46, 14, 3, { color: C.slate });
    // The zone's medallion on the left, the bill on the right.
    zoneVignette(ctx, zi, x + 128, y + 168, 1.08);
    const tx = x + 228;
    const tw = w - 228 - 40;
    const cx = tx + tw / 2;
    // The bill, centred on the medallion: stop, name, tagline, zone.
    ctx.font = `italic 18px ${SERIF}`;
    const lines = wrapLines(ctx, TAGLINES[id] ?? "", tw - 10);
    const top = y + 168 - (40 + 42 + lines.length * 26 + 18) / 2;
    spacedText(ctx, `STOP ${id}`, cx, top, 14, 3, { color: C.slate });
    ctx.font = `italic bold 34px ${SERIF}`;
    ctx.fillStyle = C.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(def.name, cx, top + 40, tw);
    ctx.font = `italic 18px ${SERIF}`;
    ctx.fillStyle = C.charcoal;
    lines.forEach((l, i) => ctx.fillText(l, cx, top + 82 + i * 26));
    spacedText(ctx, ZONES[zi].name.toUpperCase(), cx, top + 82 + lines.length * 26 + 18, 14, 3, { color: C.slate });
    spacedText(ctx, "A RIVER JOURNEY IN FIVE REELS", x + w / 2, y + h - 44, 14, 3, { color: C.ink });
    // A reel turning in the corner.
    reelIcon(ctx, x + w - 56, y + 54, 16, { rim: C.paper, spin: t * 1.6 });
    ctx.restore();
  }

  // One reel slot on the shelf.
  function tile(ctx, id, zi, li, t) {
    const c = cell(zi, li);
    const isSel = selected === id;
    const found = store.hasReel(id);
    const open = isUnlocked(id);
    const cx = c.x + c.w / 2;
    const cy = c.y + 36;
    ctx.save();
    roundRect(ctx, c.x, c.y, c.w, c.h, 10);
    ctx.fillStyle = isSel ? C.paper : found ? C.charcoal : C.ink;
    ctx.fill();
    ctx.lineWidth = isSel ? 4 : 2;
    ctx.strokeStyle = isSel ? C.paper : C.slate;
    ctx.stroke();
    if (found) {
      reelIcon(ctx, cx, cy, 25, { fill: isSel ? C.ink : C.paper, rim: null, spin: isSel ? t * 1.6 : 0 });
    } else if (open) {
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = isSel ? C.slate : C.ash;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      spacedText(ctx, "?", cx, cy + 1, 18, 0, { color: isSel ? C.slate : C.ash, italic: true });
    } else {
      padlock(ctx, cx, cy, isSel ? C.ash : C.slate);
    }
    const lc = isSel ? C.ink : found ? C.paper : open ? C.ash : C.slate;
    spacedText(ctx, id, cx, c.y + c.h - 15, 14, 3, { color: lc });
    ctx.restore();
  }

  const screen = {
    open() {
      const found = ZONES.flatMap((z) => z.levels).filter((id) => store.hasReel(id));
      selected = found[0] ?? "1-1";
      flash = null;
      app.go("booth");
    },

    draw(ctx, t) {
      now = t;
      // The poster: black, in the menus' frame (the map's, in paper).
      boldFrame(ctx, PAGE, { color: C.paper, fill: C.ink });

      // Header.
      button(ctx, BACK, "MAP", { size: 18, spacing: 3, pressed: pressed("back") });
      spacedText(ctx, "THE PROJECTION BOOTH", W / 2, HEAD_Y, 34, 8);
      const rw = spacedText(ctx, `${store.totalReels()} / 15`, W - M, HEAD_Y + 1, 18, 3, { color: C.paper, align: "right" });
      reelIcon(ctx, W - M - rw - 22, HEAD_Y, 11, { fill: C.paper, rim: null });

      // Film reels: the shelf (one column per zone) and the lobby card.
      heading(ctx, "FILM REELS", M, TOP + 8, M + 5 * TILE_W + 4 * GAP);
      ZONES.forEach((z, zi) => {
        // A label keeps to its column (a long one closes up its spacing).
        const [size, spacing] = fitLabel(ctx, SHORT[zi], TILE_W + GAP - 4, 14, 3);
        spacedText(ctx, SHORT[zi], cell(zi, 0).x + TILE_W / 2, SHELF_Y - 20, size, spacing, { color: C.silver });
        z.levels.forEach((id, li) => tile(ctx, id, zi, li, t));
      });
      lobbyCard(ctx, selected, t);

      // Jukebox.
      heading(ctx, "JUKEBOX", M, JUKE_Y - HEAD_GAP, W - M, "TAP TO PLAY  \u00b7  TAP AGAIN TO STOP");
      ZONES.forEach((z, i) => {
        const open = zoneOpen(i);
        const b = songButton(i);
        const on = playing === z.song;
        button(ctx, b, open ? SONGS[z.song].title : "Locked", {
          primary: on,
          pressed: on || pressed(`song${i}`),
          disabled: !open,
          size: 18,
          spacing: 0,
          italic: true,
        });
        if (on) risingNotes(ctx, b, t);
      });

      // Film looks.
      const reels = store.totalReels();
      const cur = store.getSettings().filter;
      heading(ctx, "FILM LOOK", M, FILM_Y - HEAD_GAP, W - M, "FILM REELS UNLOCK NEW LOOKS");
      FILTERS.forEach((f, i) => {
        const open = reels >= f.reels;
        button(ctx, filterButton(i), open ? f.name : `${f.reels} REELS`, {
          primary: cur === f.id,
          pressed: cur === f.id || pressed(`film${i}`),
          disabled: !open,
          size: 18,
          spacing: 3,
        });
      });
    },

    tap(x, y) {
      if (x < 0) {
        if (x === -2) {
          stopJukebox();
          app.openMap();
        }
        return true;
      }
      const press = (key) => (flash = { key, until: now + 0.16 });
      if (inside(x, y, BACK, TAP_PAD)) {
        stopJukebox();
        app.openMap();
        return true;
      }
      for (let zi = 0; zi < ZONES.length; zi++) {
        for (let li = 0; li < 3; li++) {
          if (inside(x, y, cell(zi, li))) selected = ZONES[zi].levels[li];
        }
        if (inside(x, y, songButton(zi), TAP_PAD) && zoneOpen(zi)) {
          press(`song${zi}`);
          const song = ZONES[zi].song;
          if (playing === song) stopJukebox();
          else {
            audio.unlock();
            store.setSetting("muted", false);
            audio.setMuted(false);
            audio.resume();
            audio.startMusic(song);
            playing = song;
          }
        }
      }
      FILTERS.forEach((f, i) => {
        if (inside(x, y, filterButton(i), TAP_PAD) && store.totalReels() >= f.reels) {
          press(`film${i}`);
          store.setSetting("filter", f.id);
        }
      });
      return true;
    },
  };

  extras.register("booth", screen);
}
