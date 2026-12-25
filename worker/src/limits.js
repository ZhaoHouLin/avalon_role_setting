// Limits on what one source, one seat or one room can cost in storage writes. Kept out of index.js:
// everything the worker's entry module exports is taken by the runtime as a handler or a class.

// Requests one source may send in any `periodMs`, kept by the Limiter Durable Object, which
// saves what it has counted after every `saveEvery` let through.
export const SOURCE_LIMITS = {
  create: { limit: 10, periodMs: 60 * 1000, saveEvery: 1 },
  join: { limit: 60, periodMs: 60 * 1000, saveEvery: 10 },
  ws: { limit: 60, periodMs: 60 * 1000, saveEvery: 10 },
};

// An allowance: up to `burst` at once, then one more every `refillMs`.
export const SEAT_CHANGES = { burst: 60, refillMs: 30 * 1000 };
export const JOINS = { burst: 30, refillMs: 60 * 1000 };
export const RECONNECTS = { burst: 20, refillMs: 60 * 1000 };
// The rows (puts and alarms) a room may write in its life (at most 24 hours), beyond which it takes
// no more changes.
export const ROOM_WRITE_CAP = 10_000;

// What an allowance has left now, from what it had left at `at` (nothing used yet: all of it).
export function allowanceLeft(pool, { burst, refillMs }, now) {
  if (!pool) return burst;
  return Math.min(burst, pool.left + (now - pool.at) / refillMs);
}

// The allowance with one used now, or null when there is none to use.
export function useAllowance(pool, kind, now) {
  const left = allowanceLeft(pool, kind, now);
  return left < 1 ? null : { left: left - 1, at: now };
}

// The key a source is counted under: an IPv4 address as it is, an IPv6 address by its /64,
// the block one connection (or one host) usually has to itself.
export function sourceKey(address) {
  if (!address) return "unknown";
  if (!address.includes(":")) return address;
  // An IPv4 address written as IPv6 (::ffff:1.2.3.4) is that IPv4 address.
  const v4 = address.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) return v4[1];
  const [head, tail = ""] = address.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = address.includes("::") && tail ? tail.split(":") : [];
  const groups = address.includes("::") ? [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back] : front;
  return `${groups.slice(0, 4).map((group) => (parseInt(group, 16) || 0).toString(16)).join(":")}::/64`;
}
