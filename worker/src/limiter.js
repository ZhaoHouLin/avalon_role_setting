// Per-source limits kept by the worker itself. The platform's rate limiting binding takes its
// configuration on the Workers Free plan but does not refuse anything (card 524), so each source
// key has a Durable Object of its own that counts its recent requests.
//
// The counts live in memory only and are never written to storage: a limiter costs no storage
// rows. When the object is evicted after a quiet spell the counts start again from nothing, which
// only ever lets a source in, never shuts one out wrongly; a source sending fast enough to matter
// keeps its object awake.
import { SOURCE_LIMITS } from "./limits.js";

export class Limiter {
  constructor() {
    // Per limit, the times (ms) of the requests let through in the last period, oldest first.
    this.counts = new Map();
  }

  async fetch(request) {
    const name = new URL(request.url).pathname.slice(1);
    const rule = SOURCE_LIMITS[name];
    if (!rule) return Response.json({ error: "No such limit" }, { status: 400 });
    const now = Date.now();
    // A sliding window: the 11th room within any 60 seconds is refused, wherever the minute starts.
    const times = (this.counts.get(name) ?? []).filter((at) => now - at < rule.periodMs);
    const success = times.length < rule.limit;
    if (success) times.push(now);
    this.counts.set(name, times);
    return Response.json({ success });
  }
}
