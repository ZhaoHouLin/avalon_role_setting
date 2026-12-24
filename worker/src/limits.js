// Limits on what one source or one room can cost. Kept out of index.js: everything the worker's
// entry module exports is taken by the runtime as a handler or a Durable Object class.

// Lobby changes (joining, leaving, ready, rules, seats, phone changes) a room takes: a burst of
// WRITE_BURST, then one per WRITE_REFILL_MS. Game actions are not counted: each must move the game on.
export const WRITE_BURST = 120;
export const WRITE_REFILL_MS = 15 * 1000;

// The lobby changes a room has left now, from what it had left at `at`.
export function budgetLeft(budget, now) {
  if (!budget) return WRITE_BURST;
  return Math.min(WRITE_BURST, budget.left + (now - budget.at) / WRITE_REFILL_MS);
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
