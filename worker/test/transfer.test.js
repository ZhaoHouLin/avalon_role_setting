import { describe, expect, it } from "vitest";
import {
  bearer, client, current, lobby, propose, readMe, send, setReady, startedRoom,
} from "./helpers.js";
import { backdate, connect, edit, enter, HOUR, inRoom, MINUTE, stored, upgrade } from "./socket.js";

const transfer = (room, session, body = {}) => send(room.call, room.code, session, "transfer", body);

// A new phone has its own address and no token.
const claim = (room, body, headers = {}, call = client()) => call(`/api/rooms/${room.code}/claim`, {
  method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body),
});

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

async function codeFor(room, seat) {
  const response = await transfer(room, room.sessions[seat - 1]);
  expect(response.status).toBe(200);
  return (await response.json()).code;
}

const alarmOf = (room) => inRoom(room, (storage) => storage.getAlarm());

describe("transfer", () => {
  it("hands out a code that is good for 2 minutes", async () => {
    const room = await lobby(2);
    const before = Date.now();
    const response = await transfer(room, room.sessions[1]);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["code", "expiresAt"]);
    expect(body.code).toMatch(/^[0-9a-f]{64}$/);
    expect(body.expiresAt).toBeGreaterThanOrEqual(before + 120_000);
    expect(body.expiresAt).toBeLessThanOrEqual(Date.now() + 120_000);
  });

  it("checks the room, the session and the content", async () => {
    const room = await lobby(2);
    await expectError(await transfer({ ...room, code: "ABCDEFGH" }, room.host), 404, "Room not found");
    await expectError(await transfer(room, { token: "0".repeat(64) }), 401, "Invalid session");
    await expectError(await transfer(room, room.host, []), 400, "Invalid request body");
  });

  it("stores nothing about live updates until it is used", async () => {
    const room = await startedRoom(5);
    expect(await stored(room)).not.toHaveProperty("live");
    await codeFor(room, 2);
    const { live } = await stored(room);
    expect(Object.keys(live.transfers)).toEqual([room.sessions[1].playerId]);
    expect(live).not.toHaveProperty("claims");
  });

  it("does not make anybody offline in a room nobody has connected to", async () => {
    const room = await lobby(3);
    await codeFor(room, 2);
    await expectError(
      await send(room.call, room.code, room.host, "kick", { playerId: room.sessions[2].playerId }),
      409, "Player is not offline",
    );
  });

  it("counts as an action that keeps the room", async () => {
    const room = await lobby(2);
    await inRoom(room, async (storage) => {
      const value = await storage.get("room");
      value.alarmAt -= HOUR;
      await storage.put("room", value);
      await storage.setAlarm(value.alarmAt);
    });
    const before = Date.now();
    await codeFor(room, 2);
    expect(await alarmOf(room)).toBeGreaterThanOrEqual(before + 6 * HOUR);
  });
});

describe("claiming with a code", () => {
  it("moves the seat to the new token, keeping everything else", async () => {
    const room = await startedRoom(5);
    await propose(room, [1, 2]);
    const { step } = await current(room);
    expect((await send(room.call, room.code, room.host, "vote", { step, approve: false })).status).toBe(200);
    const before = await readMe(room, room.host);

    const response = await claim(room, { code: await codeFor(room, 1) });
    expect(response.status).toBe(200);
    const { token, ...me } = await response.json();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(token).not.toBe(room.host.token);
    expect(me).toEqual(before);
    expect(me.game.myVote).toBe(false);
    expect(me.players[0].isHost).toBe(true);
    expect(await readMe(room, { token })).toEqual(before);
    await expectError(
      await room.call(`/api/rooms/${room.code}/me`, { headers: bearer(room.host) }), 401, "Invalid session",
    );
  });

  it("keeps a player ready in the lobby", async () => {
    const room = await lobby(2);
    expect((await setReady(room.call, room.code, room.sessions[1])).status).toBe(200);
    const moved = await (await claim(room, { code: await codeFor(room, 2) })).json();
    expect(moved.players[1]).toEqual({ id: room.sessions[1].playerId, name: "Player 2", ready: true, isHost: false });
    expect(moved.role).toBe(null);
  });

  it("answers the same 403 to any code that will not do", async () => {
    const room = await lobby(3);
    const other = await lobby(3);
    const refuse = async (code) => expectError(await claim(room, { code }), 403, "Invalid code");

    const used = await codeFor(room, 2);
    expect((await claim(room, { code: used })).status).toBe(200);
    await refuse(used);

    const expired = await codeFor(room, 3);
    await edit(room, (value) => { value.live.transfers[room.sessions[2].playerId].until -= 2 * MINUTE; });
    await refuse(expired);

    const replaced = await codeFor(room, 1);
    const newer = await codeFor(room, 1);
    await refuse(replaced);
    await refuse("0".repeat(64));
    await refuse(7);
    await refuse(null);
    await refuse(await codeFor(other, 2));
    expect((await claim(room, { code: newer })).status).toBe(200);
  });

  it("checks the room and the content", async () => {
    const room = await lobby(1);
    await expectError(await claim({ code: "ABCDEFGH" }, { code: "x" }), 404, "Room not found");
    await expectError(await claim(room, "{"), 400, "Invalid JSON");
    await expectError(await claim(room, []), 400, "Invalid request body");
    await expectError(await claim(room, {}), 400, "Invalid request body");
    await expectError(await claim(room, "x".repeat(4097)), 413, "Request body too large");
  });

  it("closes the old connections, gives the new phone 2 minutes and says so", async () => {
    const room = await startedRoom(5);
    const watcher = await enter(room, room.sessions[0]);
    const old = await enter(room, room.sessions[1]);
    const second = await enter(room, room.sessions[1]);
    await edit(room, (value) => { value.live.left = { [room.sessions[1].playerId]: Date.now() }; });
    const code = await codeFor(room, 2);
    const before = Date.now();
    expect((await claim(room, { code })).status).toBe(200);
    expect(await old.closed).toBe(4001);
    expect(await second.closed).toBe(4001);

    const { live } = await watcher.until((message) => message.live.notices.length > 0);
    expect(live.presence).toEqual(["online", "away", "away", "away", "away"]);
    expect(live.notices).toEqual([{ at: expect.any(Number), type: "seat-moved", name: "Player 2", by: [] }]);
    const value = await stored(room);
    const { at } = value.live.notices[0];
    expect(at).toBeGreaterThanOrEqual(before);
    // The closing of the old connections must not move the time again.
    expect(value.live.away[room.sessions[1].playerId]).toBe(at);
    expect(value.live).not.toHaveProperty("transfers");
    expect(value.live.left ?? {}).not.toHaveProperty(room.sessions[1].playerId);
  });

  it("no longer lets the old token say hello", async () => {
    const room = await lobby(2);
    expect((await claim(room, { code: await codeFor(room, 2) })).status).toBe(200);
    expect((await upgrade(room.code)).status).toBe(101);
    const connection = await connect(room);
    connection.send({ type: "hello", token: room.sessions[1].token });
    expect(await connection.closed).toBe(4401);
  });

  it("drops the code of a player who is removed", async () => {
    const room = await lobby(3);
    await enter(room, room.sessions[0]);
    const code = await codeFor(room, 2);
    await backdate(room, room.sessions[1], 2 * MINUTE);
    expect((await send(room.call, room.code, room.host, "kick", { playerId: room.sessions[1].playerId })).status)
      .toBe(200);
    expect((await stored(room)).live).not.toHaveProperty("transfers");
    await expectError(await claim(room, { code }), 403, "Invalid code");
  });

  it("is limited like joining", async () => {
    const room = await lobby(1);
    const call = client();
    const statuses = [];
    for (let i = 0; i < 121 && statuses.at(-1) !== 429; i += 1) {
      statuses.push((await claim(room, { code: "x" }, {}, call)).status);
    }
    expect(statuses.slice(0, 60)).toEqual(Array(60).fill(403));
    expect(statuses.at(-1)).toBe(429);
  });
});
