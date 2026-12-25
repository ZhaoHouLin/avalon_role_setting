// Per-source limits kept by the worker itself. The platform's rate limiting binding takes its
// configuration on the Workers Free plan but does not refuse anything (card 524), so each source
// key has a Durable Object of its own that counts its recent requests.
//
// The object is evicted after a quiet spell of about ten seconds and loses its memory (card 526),
// so what it has counted is also saved to its storage and read back when it wakes:
// - rooms after every one let through (one row per room; the limit holds exactly);
// - joining and connections once every `saveEvery` let through (one row per ten requests), so
//   that after an eviction a source gets at most `saveEvery - 1` more than its limit in a minute.
// A refused request writes nothing.
import { SOURCE_LIMITS } from "./limits.js";

export class Limiter {
  constructor(state) {
    this.storage = state.storage;
    // Per limit, the times (ms) of the requests let through in the last period, oldest first.
    this.counts = new Map();
    // Per limit, how many were let through since the times were last saved.
    this.unsaved = new Map();
  }

  async fetch(request) {
    const name = new URL(request.url).pathname.slice(1);
    const rule = SOURCE_LIMITS[name];
    if (!rule) return Response.json({ error: "No such limit" }, { status: 400 });
    const now = Date.now();
    if (!this.counts.has(name)) this.counts.set(name, (await this.storage.get(name)) ?? []);
    // A sliding window: the 11th room within any 60 seconds is refused, wherever the minute starts.
    const times = this.counts.get(name).filter((at) => now - at < rule.periodMs);
    this.counts.set(name, times);
    const success = times.length < rule.limit;
    if (success) {
      times.push(now);
      const unsaved = (this.unsaved.get(name) ?? 0) + 1;
      if (unsaved >= rule.saveEvery) {
        await this.storage.put(name, times);
        this.unsaved.set(name, 0);
      } else {
        this.unsaved.set(name, unsaved);
      }
    }
    return Response.json({ success });
  }
}
