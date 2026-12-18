import { describe, expect, it } from "vitest";
import { lobby, newIp, origin, setReady } from "./helpers.js";
import { connect, enter, inRoom, upgrade } from "./socket.js";

// Opens a connection that never says who it is.
async function silent(code, ip) {
  const response = await upgrade(code, { "CF-Connecting-IP": ip });
  if (response.status !== 101) return { status: response.status, response };
  const ws = response.webSocket;
  const closed = new Promise((resolve) => ws.addEventListener("close", (event) => resolve(event.code)));
  ws.accept();
  return { status: 101, ws, closed };
}

const waiting = (room) => inRoom(room, (_, state) => state.getWebSockets()
  .filter((ws) => { const a = ws.deserializeAttachment(); return !a?.closed && !a?.playerId; }).length);

describe("connections that never say hello", () => {
  it("cannot keep a seat from connecting, even when one source opens fifty", async () => {
    const room = await lobby(2);
    const ip = newIp();
    const opened = [];
    for (let i = 0; i < 50; i += 1) opened.push(await silent(room.code, ip));
    expect(opened.map((item) => item.status)).toEqual(Array(50).fill(101));

    const player = await enter(room, room.sessions[1]);
    expect(player.first.state.playerId).toBe(room.sessions[1].playerId);
    expect(await waiting(room)).toBeLessThanOrEqual(20);
    // The oldest silent ones were the ones let go.
    expect(await opened[0].closed).toBe(4408);
  });

  it("never push out a seat that has already said hello", async () => {
    const room = await lobby(3);
    const players = [await enter(room, room.sessions[1]), await enter(room, room.sessions[2])];
    const ip = newIp();
    for (let i = 0; i < 50; i += 1) expect((await silent(room.code, ip)).status).toBe(101);

    expect((await setReady(room.call, room.code, room.sessions[0])).status).toBe(200);
    for (const player of players) {
      const message = await player.until((item) => item.type === "state" && item.state.players[0].ready);
      expect(message.state.playerId).toBeDefined();
    }
    expect(players.every((player) => player.ws.readyState === WebSocket.OPEN)).toBe(true);
  });
});

describe("rate limiting connections", () => {
  it("limits one source to 60 connections a minute without affecting other sources", async () => {
    const room = await lobby(1);
    const ip = newIp();
    const statuses = [];
    let limited;
    // The limiter counts in fixed 60 second windows, so one of two windows has to go over.
    for (let i = 0; i < 121; i += 1) {
      const item = await silent(room.code, ip);
      statuses.push(item.status);
      item.ws?.close(1000);
      if (item.status === 429) { limited = item.response; break; }
    }
    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(101));
    expect(limited).toBeDefined();
    expect(await limited.json()).toEqual({ error: "Too many requests" });
    expect(limited.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect((await silent(room.code, newIp())).status).toBe(101);
  }, 30_000);

  it("lets ten phones on one Wi-Fi all reconnect at once, three times over", async () => {
    const room = await lobby(10);
    const ip = newIp();
    for (let round = 0; round < 3; round += 1) {
      const connections = await Promise.all(room.sessions.map((session) => enter(room, session, { ip })));
      expect(connections.map((c) => c.first.state.playerId)).toEqual(room.sessions.map((s) => s.playerId));
      for (const c of connections) c.ws.close(1000);
      await Promise.all(connections.map((c) => c.closed));
    }
  }, 30_000);
});
