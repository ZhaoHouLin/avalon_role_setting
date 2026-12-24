import { evictDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { lobby,propose, readMe, setReady, startedRoom } from "./helpers.js";
import { connect, enter, enterAll, inRoom, roomStub, SECOND, stored, upgrade } from "./socket.js";

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("opening a connection", () => {
  it("checks the origin, the upgrade and the room", async () => {
    const room = await lobby(1);
    await expectError(await upgrade(room.code, { Origin: "https://evil.example" }), 403, "Origin not allowed");
    await expectError(await room.call(`/api/rooms/${room.code}/ws`), 426, "Expected a WebSocket upgrade");
    await expectError(await upgrade("ABCDEFGH"), 404, "Room not found");
    const accepted = await upgrade(room.code.toLowerCase());
    expect(accepted.status).toBe(101);
    accepted.webSocket.accept();
  });

  it("holds at most 20 connections that have not said hello, letting the oldest go", async () => {
    const room = await lobby(1);
    const silent = [];
    for (let i = 0; i < 21; i += 1) silent.push(await connect(room));
    expect(await silent[0].closed).toBe(4408);
    const open = await inRoom(room, (_, state) => state.getWebSockets()
      .filter((ws) => !ws.deserializeAttachment()?.closed).length);
    expect(open).toBe(20);
  });
});

describe("hello", () => {
  it("is answered with the seat's own /me and the live data", async () => {
    const room = await lobby(2);
    const before = Date.now();
    const { first } = await enter(room, room.sessions[1]);
    expect(first.now).toBeGreaterThanOrEqual(before);
    expect(first.now).toBeLessThanOrEqual(Date.now());
    expect(first).toEqual({
      type: "state",
      now: first.now,
      state: await readMe(room, room.sessions[1]),
      live: { presence: ["away", "online"], skip: null, notices: [], claims: [] },
    });
  });

  it.each([
    ["a wrong token", { type: "hello", token: "0".repeat(64) }],
    ["no token", { type: "hello" }],
    ["another type", { type: "state", token: "x" }],
    ["invalid JSON", "{"],
    ["null", "null"],
    ["binary data", new Uint8Array([1, 2, 3])],
  ])("closes with 4401 on %s", async (_label, message) => {
    const room = await lobby(1);
    const connection = await connect(room);
    if (message instanceof Uint8Array) connection.ws.send(message);
    else connection.send(message);
    expect(await connection.closed).toBe(4401);
  });

  it("closes with 4401 over 4096 bytes, counting bytes and not characters", async () => {
    const room = await lobby(1);
    const hello = (padding) => JSON.stringify({ type: "hello", token: room.host.token, padding });
    const fits = await connect(room);
    fits.send(hello("a".repeat(4096 - hello("").length)));
    expect((await fits.next()).type).toBe("state");
    const long = await connect(room);
    long.send(hello("あ".repeat(1400)));
    expect(await long.closed).toBe(4401);
  });

  it("closes with 4408 when none arrives within 10 seconds, and only then", async () => {
    const room = await lobby(1);
    const real = globalThis.setTimeout;
    const delays = [];
    // Shortens only the server's 10 second wait.
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation((run, ms, ...rest) => {
      if (ms !== 10_000) return real(run, ms, ...rest);
      delays.push(ms);
      return real(run, 300, ...rest);
    });
    try {
      const silent = await connect(room);
      const greeting = await connect(room);
      greeting.send({ type: "hello", token: room.host.token });
      await greeting.next();
      expect(await silent.closed).toBe(4408);
      await sleep(400);
      expect(greeting.ws.readyState).toBe(WebSocket.OPEN);
      expect(delays).toEqual([10_000, 10_000]);
    } finally {
      spy.mockRestore();
    }
  });

  it("stores who connected, never the token", async () => {
    const room = await lobby(1);
    await enter(room, room.host);
    const attachments = await inRoom(room, (_, state) => state.getWebSockets().map((ws) => ws.deserializeAttachment()));
    expect(attachments).toEqual([{ playerId: room.host.playerId, helloAt: expect.any(Number) }]);
    expect(JSON.stringify(attachments)).not.toContain(room.host.token);
  });
});

describe("after hello", () => {
  it("tells every seat about an action within 2 seconds, each from its own view", async () => {
    const room = await startedRoom(5);
    const connections = await enterAll(room);
    // The last one was answered with everybody already there.
    for (const connection of connections.slice(0, -1)) await connection.until(({ live }) => live.presence.every((p) => p === "online"));
    await propose(room, [1, 2]);
    for (const [index, connection] of connections.entries()) {
      const { state } = await connection.until((message) => message.state.game.stage === "vote");
      expect(state).toEqual(await readMe(room, room.sessions[index]));
    }
  });

  it("answers ping with pong and ignores everything else", async () => {
    const room = await lobby(2);
    const connection = await enter(room, room.host);
    connection.send("nonsense");
    connection.send({ type: "hello", token: room.sessions[1].token });
    connection.send("ping");
    expect(await connection.next()).toBe("pong");
    await setReady(room.call, room.code, room.host);
    const { state } = await connection.next();
    expect(state.playerId).toBe(room.host.playerId);
  });

  it("keeps the seat of every connection through hibernation", async () => {
    const room = await lobby(3);
    const connections = await enterAll(room);
    for (const connection of connections.slice(0, -1)) await connection.until(({ live }) => live.presence.every((p) => p === "online"));
    await evictDurableObject(roomStub(room));
    await setReady(room.call, room.code, room.host);
    for (const [index, connection] of connections.entries()) {
      const { state } = await connection.next();
      expect(state.playerId).toBe(room.sessions[index].playerId);
      expect(state.players[0].ready).toBe(true);
    }
  });

  it("closes the oldest connection of a seat beyond 3 with 4000", async () => {
    const room = await lobby(1);
    const connections = [];
    for (let i = 0; i < 4; i += 1) {
      connections.push(await enter(room, room.host));
      await sleep(5);
    }
    expect(await connections[0].closed).toBe(4000);
    await setReady(room.call, room.code, room.host);
    for (const connection of connections.slice(1)) {
      await connection.until(({ state }) => state.players[0].ready);
    }
  });

  it("answers a close, so that the phone's side ends too", async () => {
    const room = await lobby(2);
    const connection = await enter(room, room.host);
    const witness = await enter(room, room.sessions[1]);
    connection.ws.close(1000);
    expect(await Promise.race([connection.closed, sleep(1000)])).toBe(1000);
    await witness.until(({ live }) => live.presence[0] === "away");
    const silent = await connect(room);
    silent.ws.close();
    expect(await Promise.race([silent.closed, sleep(1000)])).toEqual(expect.any(Number));
  });

  it("starts the skip times with the step", async () => {
    const room = await startedRoom(5);
    const before = await stored(room);
    const { first } = await enter(room, room.host);
    expect(first.live.skip).toEqual({ host: before.stepAt + 180 * SECOND, anyone: before.stepAt + 360 * SECOND });
    await propose(room, [1, 2]);
    expect((await stored(room)).stepAt).toBeGreaterThanOrEqual(before.stepAt);
  });

  it("adds nothing to the room until someone connects", async () => {
    const room = await lobby(1);
    expect(Object.keys(await stored(room)).sort()).toEqual(["alarmAt", "createdAt", "phase", "players", "roomCode", "table", "writes"]);
    await connect(room);
    expect(Object.keys(await stored(room)).sort()).toEqual(["alarmAt", "createdAt", "phase", "players", "roomCode", "table", "writes"]);
    await enter(room, room.host);
    expect(Object.keys(await stored(room)).sort())
      .toEqual(["alarmAt", "createdAt", "live", "phase", "players", "roomCode", "table", "writes"]);
  });
});
