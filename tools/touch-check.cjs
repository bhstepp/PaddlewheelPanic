// Real-touch checks of input.js and the game it drives, through the browser's
// own touch events on a landscape phone (844 x 390): what the level check's
// scripted probes cannot show (the bot never touches the glass).
//   1. One thumb holds a hookSwing; the other whistles or taps mid-swing: the
//      swing runs as long as with one thumb, and he does not fall there.
//   2. One thumb holds a full jump; the other whistles during the rise: the
//      jump still rises its full height.
//   3. A whistle swipe whose finger lands just after a stomp: the bounce
//      rises exactly as with no second finger.
//   4. A short quick flick down (45 px in 32 ms): a slide, not a jump.
// Usage: node tools/touch-check.cjs [repo root, default: this checkout]
// The files are served from disk (no server needed). Needs Playwright (npm i
// -g playwright): a dev tool only, never shipped. Exit code 1 on a failure.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(process.argv[2] ?? path.join(__dirname, ".."));
const ORIGIN = "http://touch-check.test";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await ctx.route(ORIGIN + "/**", async (route) => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: "" });
    let body = fs.readFileSync(file);
    // Reach into the running game: one line added to main.js as it is served.
    if (p === "/www/src/main.js") body = Buffer.from(body + "\nwindow.__t = { game, input, openLevel, startRun, get screen() { return screen; } };\n");
    await route.fulfill({ status: 200, body, headers: { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" } });
  });
  await ctx.addInitScript(() => {
    window.__log = [];
    for (const t of ["pointerdown", "pointerup"]) window.addEventListener(t, (e) => window.__log.push({ k: t, id: e.pointerId, now: performance.now() }), { capture: true });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(ORIGIN + "/www/index.html");
  await page.waitForFunction(() => !!window.__t, null, { timeout: 20000 });
  const cdp = await ctx.newCDPSession(page);
  // touchStart and touchMove list every point down; touchEnd lists the points
  // it lifts (none: all of them).
  const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 5, radiusY: 5, force: 1 })) });
  // Plays [[ms, type, points]], each sent on time without waiting for the
  // one before to be answered (CDP round trips would delay a quick flick).
  const play = async (steps) => {
    const t0 = Date.now();
    const sent = [];
    for (const [ms, type, pts] of steps) {
      const wait = t0 + ms - Date.now();
      if (wait > 0) await sleep(wait);
      sent.push(touch(type, pts));
    }
    await Promise.all(sent);
  };
  const stroke = (at, a, dy, dur, others = []) => {
    const out = [];
    for (let i = 1; i <= 3; i++) out.push([at + Math.round((dur * i) / 3), "touchMove", [...others, { x: a.x, y: Math.round(a.y + (dy * i) / 3), id: a.id }]]);
    return out;
  };
  // A course: start it, and trace the hero every physics step.
  const start = async (def, zoneLevel = "1-1") => {
    await page.evaluate(async ({ def, zoneLevel }) => {
      const { zoneOf } = await import("/www/src/zones/index.js");
      window.__t.openLevel(def.id, { def, zone: zoneOf(zoneLevel), mode: "check" });
      window.__t.startRun();
      const g = window.__t.game;
      if (!g.__traced) {
        g.__traced = true;
        const step = g.step.bind(g);
        g.step = (...a) => {
          step(...a);
          const h = g.hero;
          window.__trace.push({ now: performance.now(), y: h.y, ground: !!h.ground, swing: !!h.swing, sliding: h.sliding, falls: g.falls, stomps: g.stomps });
        };
      }
      window.__trace = [];
    }, { def, zoneLevel });
    await page.waitForFunction(() => window.__t.screen === "play");
  };
  const reset = () => page.evaluate(() => { window.__trace = []; window.__log = []; });
  const grab = () => page.evaluate(() => ({ trace: window.__trace.slice(), log: window.__log.slice() }));
  const heroAt = (x) => page.waitForFunction((x) => window.__t.game.hero.x >= x, x, { polling: 4, timeout: 20000 });
  const results = [];
  const check = (name, ok, text) => {
    results.push(ok);
    console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${text}`);
  };
  const P = { x: 600, y: 200, id: 1 };
  const Q = { x: 250, y: 250, id: 2 };

  // 1. Two thumbs on a hook.
  {
    const hookRun = async (second) => {
      await start({ id: "TC", name: "Touch check", seed: 7, speed: [410, 410], creep: 0, chunks: [["start"], ["hookSwing", 0.5], ["warmup", 0]] });
      const info = await page.evaluate(() => {
        const g = window.__t.game;
        const k = g.level.hooks[0];
        const docks = g.level.platforms.filter((p) => p.type === "dock").sort((a, b) => a.x - b.x);
        return { hook: k.x, firstEnd: docks[0].x + docks[0].w, far: docks.find((d) => d.x > k.x).x };
      });
      // Hop the gap before the hook's ledge, then thumb 1 jumps and hangs on.
      await heroAt(info.firstEnd - 70);
      await play([[0, "touchStart", [P]], [30, "touchEnd", []]]);
      await heroAt(info.hook - 260);
      await reset();
      const steps = [[0, "touchStart", [P]]];
      if (second === "whistle") steps.push([310, "touchStart", [P, Q]], ...stroke(310, Q, -90, 48, [P]), [420, "touchEnd", [{ ...Q, y: Q.y - 90 }]]);
      if (second === "tap") steps.push([310, "touchStart", [P, Q]], [350, "touchEnd", [Q]]);
      steps.push([1300, "touchEnd", []]);
      await play(steps);
      await sleep(900);
      const { trace, log } = await grab();
      const t0 = log.find((e) => e.k === "pointerdown").now;
      const swing = trace.filter((s) => s.swing);
      const lifted = log.filter((e) => e.k === "pointerup").map((e) => Math.round(e.now - t0));
      // Falls until he comes down after the swing (the course goes on with no input).
      const end = swing.length ? trace.findIndex((s) => s.now > swing[swing.length - 1].now && s.ground) : -1;
      const falls = end < 0 ? 1 : trace[end].falls - trace[0].falls;
      return { ms: swing.length ? Math.round(swing[swing.length - 1].now - swing[0].now) : 0, falls, lifted };
    };
    const one = await hookRun(null);
    for (const second of ["whistle", "tap"]) {
      const r = await hookRun(second);
      check(`hook held by thumb 1, thumb 2 ${second === "tap" ? "taps" : "whistles"} mid-swing`, r.ms > 0 && Math.abs(r.ms - one.ms) <= 40 && r.falls === 0, `swing ${r.ms} ms (one thumb: ${one.ms} ms), falls ${r.falls}, fingers lifted at ${r.lifted.join(", ")} ms`);
    }
  }

  // 2. Thumb 1 holds a full jump; thumb 2 whistles during the rise.
  {
    const jump = async (second) => {
      await start({ id: "TC", name: "Touch check", seed: 1, speed: [400, 400], creep: 0, objects: [{ type: "dock", x: -600, y: 520, w: 400000 }], landing: { x: 390000 } });
      await sleep(400);
      await reset();
      const steps = [[0, "touchStart", [P]]];
      if (second) steps.push([150, "touchStart", [P, Q]], ...stroke(150, Q, -90, 48, [P]), [270, "touchEnd", [{ ...Q, y: Q.y - 90 }]]);
      steps.push([700, "touchEnd", []]);
      await play(steps);
      await sleep(600);
      const { trace } = await grab();
      return trace.length ? Math.round((trace[0].y - Math.min(...trace.map((s) => s.y))) * 10) / 10 : 0;
    };
    const one = await jump(false);
    const two = await jump(true);
    check("full jump held by thumb 1, thumb 2 whistles at 150 ms", one > 200 && Math.abs(two - one) < 0.5, `rise ${two} px (one thumb: ${one} px)`);
  }

  // 3. A whistle swipe landing just after a stomp.
  {
    const stomp = async (second) => {
      await start({ id: "TC", name: "Touch check", seed: 1, speed: [400, 400], creep: 0, objects: [{ type: "dock", x: -600, y: 520, w: 400000 }], landing: { x: 390000 } });
      await sleep(300);
      const cx = await page.evaluate(async () => {
        const g = window.__t.game;
        const { Critter } = await import("/www/src/entities/critter.js");
        const x = Math.round(g.hero.x + 700);
        g.level.critters.push(new Critter({ x, y: 520 }));
        return x;
      });
      await heroAt(cx - 190);
      await reset();
      await play([[0, "touchStart", [P]], [30, "touchEnd", []]]);
      await page.waitForFunction(() => window.__trace.some((s) => s.stomps > window.__trace[0].stomps), null, { polling: 2, timeout: 5000 });
      if (second) await play([[40, "touchStart", [Q]], ...stroke(40, Q, -90, 48), [300, "touchEnd", []]]);
      await sleep(900);
      const { trace } = await grab();
      const i = trace.findIndex((s) => s.stomps > trace[0].stomps);
      let top = Infinity;
      for (let k = i; k < trace.length; k++) {
        if (k > i + 6 && trace[k].ground) break;
        top = Math.min(top, trace[k].y);
      }
      return Math.round((trace[i].y - top) * 10) / 10;
    };
    const plain = await stomp(false);
    const swiped = await stomp(true);
    check("whistle swipe landing 40 ms after a stomp", Math.abs(swiped - plain) < 1, `rise ${swiped} px (no second finger: ${plain} px)`);
  }

  // 4. A short quick flick down.
  {
    await start({ id: "TC", name: "Touch check", seed: 1, speed: [400, 400], creep: 0, objects: [{ type: "dock", x: -600, y: 520, w: 400000 }], landing: { x: 390000 } });
    await sleep(300);
    await reset();
    await play([[0, "touchStart", [{ ...Q, y: 180 }]], ...stroke(0, { ...Q, y: 180 }, 45, 32), [50, "touchEnd", []]]);
    await sleep(500);
    const { trace } = await grab();
    const slid = trace.some((s) => s.sliding);
    const jumped = trace.some((s) => !s.ground);
    check("a 45 px flick down in 32 ms", slid && !jumped, `${slid ? "slid" : "no slide"}, ${jumped ? "jumped" : "no jump"}`);
  }

  if (errors.length) console.log("CONSOLE ERRORS: " + errors.join(" | "));
  const failed = results.filter((r) => !r).length + (errors.length ? 1 : 0);
  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
