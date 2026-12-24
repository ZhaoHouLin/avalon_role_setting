import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { client, createRoom, newIp, origin } from "./helpers.js";

function expectCorsHeaders(response) {
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(response.headers.get("Vary")).toBe("Origin");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
}

const post = (body) => ({ method: "POST", body });

describe("cross-origin headers on error responses", () => {
  it.each([
    ["400 bad JSON on create", 400, "/api/rooms", post("{")],
    ["400 empty host name", 400, "/api/rooms", post(JSON.stringify({ hostName: "  " }))],
    ["400 bad JSON on join", 400, "/api/rooms/ABCDEFGH/join", post("{")],
    ["400 empty player name", 400, "/api/rooms/ABCDEFGH/join", post(JSON.stringify({ name: "" }))],
    ["400 bad JSON on ready", 400, "/api/rooms/ABCDEFGH/ready", post("{")],
    ["404 unknown path", 404, "/nothing", {}],
    ["404 unknown API path", 404, "/api/rooms/ABCDEFGH/nothing", {}],
    ["404 unknown room", 404, "/api/rooms/ABCDEFGH", {}],
    ["405 wrong method on a room", 405, "/api/rooms/ABCDEFGH", { method: "DELETE" }],
    ["405 wrong method on an action", 405, "/api/rooms/ABCDEFGH/join", {}],
  ])("%s", async (_label, status, path, options) => {
    const response = await client()(path, options);
    expect(response.status).toBe(status);
    expectCorsHeaders(response);
  });

  it("covers errors produced inside the room", async () => {
    const call = client();
    const { roomCode } = await createRoom(call);
    const unauthorized = await call(`/api/rooms/${roomCode}/me`);
    expect(unauthorized.status).toBe(401);
    expectCorsHeaders(unauthorized);
    const conflict = await call(`/api/rooms/${roomCode}/join`, post(JSON.stringify({ name: "Host" })));
    expect(conflict.status).toBe(409);
    expectCorsHeaders(conflict);
  });

  const createRequest = () => new Request("https://avalon.test/api/rooms", {
    method: "POST",
    headers: { Origin: origin, "CF-Connecting-IP": newIp() },
    body: JSON.stringify({ hostName: "ZZ" }),
  });
  const fakeEnv = (stubFetch) => ({
    ALLOWED_ORIGINS: origin,
    LIMITER: { idFromName: (name) => name, get: () => ({ fetch: async () => Response.json({ success: true }) }) },
    ROOMS: { idFromName: (name) => name, get: () => ({ fetch: stubFetch }) },
  });

  it("503 when no room code can be allocated", async () => {
    const response = await worker.fetch(createRequest(), fakeEnv(async () => new Response(null, { status: 409 })));
    expect(response.status).toBe(503);
    expectCorsHeaders(response);
  });

  it("500 when the room throws", async () => {
    const response = await worker.fetch(createRequest(), fakeEnv(async () => { throw new Error("boom"); }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Internal error" });
    expectCorsHeaders(response);
  });

  it("never grants an untrusted or missing origin", async () => {
    for (const headers of [{ Origin: "https://evil.example" }, {}]) {
      const response = await exports.default.fetch("https://avalon.test/api/rooms", { headers });
      expect(response.status).toBe(403);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
  });
});
