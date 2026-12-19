// Runs the planning bot off the page's thread, so that tools/level-check.html
// can play several courses at once. One message in ({ spec, opts }, as for
// runBot), one message out ({ result } or { error }).
import { runBot } from "./bot.js";

self.onmessage = async (e) => {
  try {
    self.postMessage({ result: await runBot(e.data.spec, e.data.opts) });
  } catch (err) {
    self.postMessage({ error: String((err && err.stack) || err) });
  }
};
