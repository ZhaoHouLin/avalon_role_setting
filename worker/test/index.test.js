import { exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { newIp } from "./helpers.js";

const origin = "https://zhaohoulin.github.io";
let ip;
const call = (path, options = {}) => exports.default.fetch(`https://avalon.test${path}`, {
  ...options,
  headers: { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": ip, ...options.headers },
});

describe("Avalon multiplayer Worker", () => {
  beforeEach(() => { ip = newIp(); });

  it("rejects a browser request from an untrusted origin", async () => {
    const response = await exports.default.fetch("https://avalon.test/api/rooms", {
      method: "POST",
      headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
      body: JSON.stringify({ hostName: "ZZ" }),
    });
    expect(response.status).toBe(403);
  });

  it("rejects malformed object payloads without throwing", async () => {
    const response = await call("/api/rooms", { method: "POST", body: "null" });
    expect(response.status).toBe(400);
  });

  it("creates a room with host in the player count and no public role deal", async () => {
    const response = await call("/api/rooms", {
      method: "POST",
      body: JSON.stringify({ hostName: "ZZ" }),
    });
    expect(response.status).toBe(201);
    const room = await response.json();
    expect(room.roomCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(room.players).toHaveLength(1);
    expect(room.players[0]).toMatchObject({ name: "ZZ", ready: false, isHost: true });
    expect(room).toHaveProperty("token");
    expect(room).not.toHaveProperty("roles");
    // The rules name the roles the game will have, never who gets them.
    const { rules, ...rest } = room;
    expect(rules).toEqual({ roles: ["percival", "morgana"], lady: false, lancelot: 1, custom: { roles: false, lady: false } });
    expect(JSON.stringify(rest)).not.toMatch(/merlin|morgana|assassin/i);
  });

  it("allows only the room host to start and keeps role assignments private", async () => {
    const created = await (await call("/api/rooms", {
      method: "POST", body: JSON.stringify({ hostName: "Host" }),
    })).json();
    const sessions = [created];
    let guest;
    for (const name of ["Guest", "Player 3", "Player 4", "Player 5"]) {
      const joinedResponse = await call(`/api/rooms/${created.roomCode}/join`, {
        method: "POST", body: JSON.stringify({ name }),
      });
      expect(joinedResponse.status).toBe(201);
      const session = await joinedResponse.json();
      sessions.push(session);
      if (name === "Guest") guest = session;
    }
    const denied = await call(`/api/rooms/${created.roomCode}/start`, {
      method: "POST", headers: { Authorization: `Bearer ${guest.token}` }, body: "{}",
    });
    expect(denied.status).toBe(403);
    const blockedUntilReady = await call(`/api/rooms/${created.roomCode}/start`, {
      method: "POST", headers: { Authorization: `Bearer ${created.token}` }, body: "{}",
    });
    expect(blockedUntilReady.status).toBe(409);
    for (const session of sessions) {
      const ready = await call(`/api/rooms/${created.roomCode}/ready`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ ready: true }),
      });
      expect(ready.status).toBe(200);
    }
    const started = await call(`/api/rooms/${created.roomCode}/start`, {
      method: "POST", headers: { Authorization: `Bearer ${created.token}` }, body: "{}",
    });
    expect(started.status).toBe(200);
    const state = await started.json();
    expect(state.phase).toBe("playing");
    expect(state.players).toHaveLength(5);
    expect(state).not.toHaveProperty("roles");
    expect(state.players.every((player) => !("role" in player))).toBe(true);
    const hostRole = await call(`/api/rooms/${created.roomCode}/me`, {
      headers: { Authorization: `Bearer ${created.token}` },
    });
    const guestRole = await call(`/api/rooms/${created.roomCode}/me`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    expect((await hostRole.json()).role).toHaveProperty("id");
    expect((await guestRole.json()).role).toHaveProperty("id");
    expect(await (await call(`/api/rooms/${created.roomCode}`)).json()).not.toHaveProperty("roles");
  });
});
