// The per-source limits, kept by the worker itself in a Durable Object per source (the platform's
// rate limiting binding is not enforced on the Free plan). Rooms are counted exactly, through the
// object being evicted; joining and connections are saved once every 10.
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { client, createRoom } from "./helpers.js";
import { sourceKey } from "../src/limits.js";

const create = (call) => call("/api/rooms", { method: "POST", body: JSON.stringify({ hostName: "Host" }) });
const limiterOf = (address) => env.LIMITER.get(env.LIMITER.idFromName(sourceKey(address)));
const statuses = async (call, times) => {
  const out = [];
  for (let i = 0; i < times; i += 1) out.push((await create(call)).status);
  return out;
};

describe("per-source limits kept by the worker", () => {
  it("refuses the 11th room from one source within a minute", async () => {
    const call = client();
    expect(await statuses(call, 11)).toEqual([...Array(10).fill(201), 429]);
    const refused = await create(call);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "Too many requests" });
  });

  it("counts each source on its own", async () => {
    const first = client();
    expect((await statuses(first, 11)).at(-1)).toBe(429);
    expect(await statuses(client(), 10)).toEqual(Array(10).fill(201));
  });

  it("counts one IPv6 /64 as one source", async () => {
    const prefix = `2001:db8:${(Math.random() * 0xffff) | 0}:${(Math.random() * 0xffff) | 0}`;
    const out = [];
    for (let i = 1; i <= 11; i += 1) out.push((await create(client(`${prefix}::${i.toString(16)}`))).status);
    expect(out).toEqual([...Array(10).fill(201), 429]);
  });

  // The Limiter is evicted after a quiet spell and comes back with nothing in memory; what it
  // saved to storage is still there.
  const evict = (address) => runInDurableObject(limiterOf(address), (limiter) => {
    limiter.counts.clear();
    limiter.unsaved.clear();
  });
  // Everything the limiter remembers, in memory and in storage, is moved `ms` into the past.
  const age = (address, ms) => runInDurableObject(limiterOf(address), async (limiter, state) => {
    for (const times of limiter.counts.values()) times.forEach((_, i) => { times[i] -= ms; });
    for (const [name, times] of await state.storage.list()) await state.storage.put(name, times.map((at) => at - ms));
  });
  const address = () => `10.${80 + ((Math.random() * 9) | 0)}.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}`;

  it("still refuses the 11th room after the limiter was evicted in between", async () => {
    const ip = address();
    const call = client(ip);
    expect(await statuses(call, 10)).toEqual(Array(10).fill(201));
    await evict(ip);
    expect(await statuses(call, 1)).toEqual([429]);
  });

  it("lets the source in again once a minute has passed, evicted or not", async () => {
    const ip = address();
    const call = client(ip);
    expect((await statuses(call, 11)).at(-1)).toBe(429);
    await age(ip, 60_000);
    await evict(ip);
    expect(await statuses(call, 1)).toEqual([201]);
  });

  it("writes one row for each room let through, and none for a refused one", async () => {
    const ip = address();
    await statuses(client(ip), 12);
    await runInDurableObject(limiterOf(ip), async (_, state) => {
      expect([...(await state.storage.list()).keys()]).toEqual(["create"]);
      expect((await state.storage.get("create")).length).toBe(10);
    });
  });

  it("keeps joining within its limit plus at most 9 after an eviction, saving once every 10", async () => {
    const ip = address();
    const call = client(ip);
    const host = await createRoom(client());
    const tryJoin = (i) => call(`/api/rooms/${host.roomCode}/join`, { method: "POST", body: JSON.stringify({ name: `P${i}` }) });
    // Requests the limit counts, whatever the room answers (it fills up at 10 players).
    let let_through = 0;
    // Only the per-source limit answers "Too many requests"; the room's own refusals say otherwise.
    const passed = async (i) => (await (await tryJoin(i)).json()).error !== "Too many requests";
    for (let i = 0; i < 25; i += 1) if (await passed(i)) let_through += 1;
    await runInDurableObject(limiterOf(ip), async (_, state) => {
      expect((await state.storage.get("join")).length).toBe(20);
    });
    await evict(ip);
    for (let i = 25; i < 100; i += 1) if (await passed(i)) let_through += 1;
    expect(let_through).toBeGreaterThanOrEqual(60);
    expect(let_through).toBeLessThanOrEqual(69);
  });

  it("keeps the three limits apart: rooms, joining and connections", async () => {
    const call = client();
    const host = await createRoom(call);
    expect((await statuses(call, 10)).at(-1)).toBe(429);
    // Joining from the same source is still allowed after its rooms ran out.
    const response = await call(`/api/rooms/${host.roomCode}/join`, { method: "POST", body: JSON.stringify({ name: "Guest" }) });
    expect(response.status).toBe(201);
  });
});
