import { describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { bearer, client, createRoom, join, newIp, origin, setReady, start } from "./helpers.js";

const create = (call) => call("/api/rooms", { method: "POST", body: JSON.stringify({ hostName: "Host" }) });

// The limiter counts in fixed 60 second windows. A test may straddle one window
// boundary, so send 2 * limit + 1 requests: one window then has to exceed the limit.
async function statusesUpToLimit(limit, send) {
  const statuses = [];
  for (let i = 0; i < 2 * limit + 1; i += 1) {
    const response = await send(i);
    statuses.push(response.status);
    if (response.status === 429) return { statuses, limited: response };
  }
  return { statuses };
}

async function expectLimited(response) {
  expect(await response.json()).toEqual({ error: "Too many requests" });
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(response.headers.get("Vary")).toBe("Origin");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
}

describe("rate limiting", () => {
  it("limits room creation to 10 per source without affecting other sources", async () => {
    const call = client();
    const { statuses, limited } = await statusesUpToLimit(10, () => create(call));
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
    expect(limited).toBeDefined();
    await expectLimited(limited);
    expect((await create(client())).status).toBe(201);
  });

  it("limits joins to 60 per source without affecting other sources", async () => {
    const call = client();
    const { statuses, limited } = await statusesUpToLimit(60, (i) => join(call, "ABCDEFGH", `P${i}`));
    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(404));
    expect(limited).toBeDefined();
    await expectLimited(limited);
    expect((await join(client(), "ABCDEFGH", "Other")).status).toBe(404);
  });

  it("counts seat claims together with joins", async () => {
    const call = client();
    const claim = () => call("/api/rooms/ABCDEFGH/claim", { method: "POST", body: JSON.stringify({ playerId: "x" }) });
    const { statuses, limited } = await statusesUpToLimit(60, (i) => (i % 2 ? claim() : join(call, "ABCDEFGH", `P${i}`)));
    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(404));
    expect(limited).toBeDefined();
    await expectLimited(limited);
    expect((await claim()).status).toBe(429);
  });

  it("counts seat changes together with joins", async () => {
    const call = client();
    const seats = () => call("/api/rooms/ABCDEFGH/seats", { method: "POST", body: JSON.stringify({ order: [] }) });
    const { statuses, limited } = await statusesUpToLimit(60, (i) => (i % 2 ? seats() : join(call, "ABCDEFGH", `P${i}`)));
    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(404));
    expect(limited).toBeDefined();
    await expectLimited(limited);
    expect((await seats()).status).toBe(429);
  });

  it("lets one source fill a room with 10 players", async () => {
    const call = client();
    const { roomCode } = await createRoom(call);
    for (let i = 1; i <= 9; i += 1) expect((await join(call, roomCode, `P${i}`)).status).toBe(201);
  });

  it("does not limit preflight, state, me or start", async () => {
    const call = client();
    const host = await createRoom(call);
    const code = host.roomCode;
    expect((await statusesUpToLimit(10, () => create(call))).limited).toBeDefined();
    expect((await statusesUpToLimit(60, (i) => join(call, "ABCDEFGH", `P${i}`))).limited).toBeDefined();
    for (let i = 0; i < 70; i += 1) {
      expect((await call("/api/rooms", { method: "OPTIONS" })).status).toBe(204);
      expect((await call(`/api/rooms/${code}`)).status).toBe(200);
      expect((await call(`/api/rooms/${code}/me`, { headers: bearer(host) })).status).toBe(200);
      expect((await start(call, code, host)).status).toBe(409);
    }
  }, 20_000);

  it("keys on CF-Connecting-IP and shares one fixed key without it", async () => {
    const keys = [];
    const LIMITER = {
      idFromName: (name) => { keys.push(name); return name; },
      get: () => ({ fetch: async () => Response.json({ success: false }) }),
    };
    const env = { ALLOWED_ORIGINS: origin, LIMITER, ROOMS: { idFromName: (name) => name, get: () => ({}) } };
    const ip = newIp();
    for (const path of ["/api/rooms", "/api/rooms/ABCDEFGH/join"]) {
      for (const extra of [{ "CF-Connecting-IP": ip }, {}]) {
        const response = await worker.fetch(new Request(`https://avalon.test${path}`, {
          method: "POST", headers: { Origin: origin, ...extra }, body: "{}",
        }), env);
        expect(response.status).toBe(429);
      }
    }
    expect(keys).toEqual([ip, "unknown", ip, "unknown"]);
  });
});

describe("when the limiter cannot be asked", () => {
  const down = (roomAnswer) => ({
    ALLOWED_ORIGINS: origin,
    LIMITER: { idFromName: (name) => name, get: () => ({ fetch: async () => { throw new Error("limiter down"); } }) },
    ROOMS: { idFromName: (name) => name, get: () => ({ fetch: async () => roomAnswer() }) },
  });
  const post = (path, env) => worker.fetch(new Request(`https://avalon.test${path}`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": newIp() }, body: JSON.stringify({ hostName: "ZZ", name: "ZZ" }),
  }), env);

  it("refuses to make a room, as nothing else limits that", async () => {
    const response = await post("/api/rooms", down(() => Response.json({ roomCode: "ABCDEFGH" }, { status: 201 })));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Cannot make a room right now, try again shortly" });
  });

  it("lets joining through, which the room's own allowances still hold", async () => {
    const response = await post("/api/rooms/ABCDEFGH/join", down(() => Response.json({}, { status: 201 })));
    expect(response.status).toBe(201);
  });
});
