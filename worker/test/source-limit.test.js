// The per-source limits, kept by the worker itself in a Durable Object per source (the platform's
// rate limiting binding is not enforced on the Free plan). The counts live in memory only.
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

  it("lets the source in again once a minute has passed", async () => {
    const address = `10.88.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}`;
    const call = client(address);
    expect((await statuses(call, 11)).at(-1)).toBe(429);
    // Everything counted is now a minute old.
    await runInDurableObject(limiterOf(address), (limiter) => {
      for (const times of limiter.counts.values()) times.forEach((_, i) => { times[i] -= 60_000; });
    });
    expect(await statuses(call, 1)).toEqual([201]);
  });

  it("writes nothing to storage", async () => {
    const address = `10.89.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}`;
    await statuses(client(address), 3);
    await runInDurableObject(limiterOf(address), async (_, state) => {
      expect((await state.storage.list()).size).toBe(0);
    });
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
