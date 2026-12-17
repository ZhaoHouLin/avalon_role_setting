import { describe, expect, it } from "vitest";
import { bearer, current, join, lobby, play, propose, readMe, send, startedRoom, voteAll } from "./helpers.js";
import { backdate, connect, edit, enter, enterAll, MINUTE, SECOND, stored } from "./socket.js";
import {
  attempt, canAssassinate, close, FIVE, gameOf, rig, table, TEN, toAssassination, vanish, vote,
} from "./table.js";

// Makes the current step this much older.
const waited = (room, ms) => edit(room, (value) => { value.stepAt -= ms; });
const post = (room, seat, action, body) => send(room.call, room.code, room.sessions[seat - 1], action, body);
const skip = async (room, seat) => post(room, seat, "skip", { step: (await gameOf(room)).step });
const leave = (room, seat) => post(room, seat, "leave", {});
const kick = (room, seat, target) => post(room, seat, "kick", { playerId: room.sessions[target - 1].playerId });
const noticesOf = async (room) => (await stored(room)).live.notices.map(({ at, ...rest }) => rest);
const names = async (room) => (await stored(room)).players.map((player) => player.name);

async function expectError(response, status, message) {
  expect(await response.json()).toEqual({ error: message });
  expect(response.status).toBe(status);
}

async function skipped(room, seat) {
  const response = await skip(room, seat);
  expect(response.status).toBe(200);
  return response.json();
}

describe("skip", () => {
  it("is for the host after 3 minutes and for anyone after 6", async () => {
    const room = await table();
    await waited(room, 170 * SECOND);
    await expectError(await skip(room, 1), 409, "Too early to skip");
    await waited(room, 10 * SECOND);
    await expectError(await skip(room, 2), 409, "Too early to skip");
    await waited(room, 170 * SECOND);
    await expectError(await skip(room, 2), 409, "Too early to skip");
    await waited(room, 10 * SECOND);
    const before = await gameOf(room);
    const body = await skipped(room, 2);
    expect(body).toEqual(await readMe(room, room.sessions[1]));
    expect(await gameOf(room)).toEqual({ ...before, leader: 2, step: before.step + 1 });
    expect(await noticesOf(room)).toEqual([{ type: "skipped", name: "Player 2", stage: "team" }]);
    await expectError(await skip(room, 1), 409, "Too early to skip");
  });

  it("checks the room, the session, the content and the game first", async () => {
    const room = await lobby(5);
    await expectError(await send(room.call, "ABCDEFGH", room.sessions[0], "skip", { step: 1 }), 404, "Room not found");
    await expectError(await send(room.call, room.code, { token: "no" }, "skip", {}), 401, "Invalid session");
    await expectError(await post(room, 1, "skip", {}), 400, "step must be an integer");
    await expectError(await post(room, 1, "skip", { step: 1 }), 409, "No game in progress");
    const game = await startedRoom(5);
    await waited(game, 10 * MINUTE);
    await expectError(await post(game, 1, "skip", { step: 2 }), 409, "The game has moved on");
    await edit(game, (value) => { value.game.stage = "over"; });
    await expectError(await post(game, 1, "skip", { step: 1 }), 409, "The game is already over");
  });

  it("passes the lead to the next seat when nobody else is online", async () => {
    const room = await startedRoom(5);
    await rig(room, FIVE, 5);
    await waited(room, 3 * MINUTE);
    await skipped(room, 1);
    expect(await gameOf(room)).toMatchObject({ leader: 1, rejects: 0, history: [] });
  });

  it("passes the lead over offline seats", async () => {
    const room = await table();
    await vanish(room, 2);
    await waited(room, 3 * MINUTE);
    await skipped(room, 1);
    expect((await gameOf(room)).leader).toBe(3);
  });

  it("settles a vote with those cast, without restarting the clock for each vote", async () => {
    const room = await table();
    await propose(room, [1, 2]);
    await waited(room, 2 * MINUTE);
    await vote(room, 3, true);
    await waited(room, MINUTE);
    await skipped(room, 1);
    expect((await gameOf(room)).history[0]).toMatchObject({ votes: { 3: true }, approved: true });
  });

  it("rejects a team nobody voted on", async () => {
    const room = await table();
    await propose(room, [1, 2]);
    await waited(room, 3 * MINUTE);
    await skipped(room, 1);
    expect(await gameOf(room)).toMatchObject({ stage: "team", rejects: 1, leader: 2 });
  });

  it("plays a success for everybody who has not played", async () => {
    const room = await table();
    await propose(room, [4, 5]);
    await voteAll(room, 5);
    await play(room, 4, "quest", { step: (await gameOf(room)).step, success: false });
    await waited(room, 3 * MINUTE);
    await skipped(room, 1);
    expect((await gameOf(room)).results).toEqual([
      { quest: 1, team: [4, 5], successes: 1, fails: 1, success: false },
    ]);
    expect((await noticesOf(room))[0]).toEqual({ type: "skipped", name: "Host", stage: "quest" });
  });

  it("moves the assassination on, and a skipped seat gets no other turn", async () => {
    const room = await table(TEN);
    await toAssassination(room);
    const { step } = await gameOf(room);
    for (const [from, to] of [[9, 7], [7, 8], [8, 10]]) {
      expect(await canAssassinate(room)).toEqual([from]);
      await waited(room, 3 * MINUTE);
      const before = Date.now();
      await skipped(room, 1);
      expect((await gameOf(room)).step).toBe(step);
      expect((await stored(room)).stepAt).toBeGreaterThanOrEqual(before);
      expect(await canAssassinate(room)).toEqual([to]);
    }
    expect(await noticesOf(room)).toEqual(Array(3).fill({ type: "skipped", name: "Host", stage: "assassin" }));
    // Those skipped are online, but only Oberon could still have a turn.
    await vanish(room, 10);
    expect(await canAssassinate(room)).toEqual([10]);
    const refused = await attempt(room, 9, "assassinate", { seat: 1 });
    await expectError(refused, 403, "Only the assassin can do this");
    await waited(room, 3 * MINUTE);
    await skipped(room, 1);
    expect((await gameOf(room)).ended).toEqual({ winner: "good", reason: "assassination", target: null });
  });

  it("gives good the game when no other evil player is online", async () => {
    const room = await table();
    await toAssassination(room);
    await close(room, 4);
    await waited(room, 3 * MINUTE);
    const body = await skipped(room, 1);
    expect(body.game.ended).toEqual({ winner: "good", reason: "assassination", target: null });
  });

  it("answers the same whoever holds the turn", async () => {
    const room = await table();
    await toAssassination(room);
    for (const seat of [4, 5]) {
      await expectError(await skip(room, seat), 409, "Too early to skip");
      await expectError(await skip(room, 1), 409, "Too early to skip");
    }
  });
});

describe("leave", () => {
  it("removes the seat in the lobby and forgets its session", async () => {
    const room = await lobby(3);
    const connections = await enterAll(room);
    const response = await leave(room, 2);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(await connections[1].closed).toBe(4000);
    await expectError(await leave(room, 2), 401, "Invalid session");
    expect(await names(room)).toEqual(["Host", "Player 3"]);
    expect(await noticesOf(room)).toEqual([{ type: "left", name: "Player 2" }]);
    const { live } = await connections[0].until(({ state }) => state.players.length === 2);
    expect(live.presence).toEqual(["online", "online"]);
    expect((await stored(room)).live.away).not.toHaveProperty(room.sessions[1].playerId);
  });

  it("hands the host to the next online seat", async () => {
    const room = await lobby(3);
    await enter(room, room.sessions[0]);
    await enter(room, room.sessions[2]);
    expect((await leave(room, 1)).status).toBe(200);
    expect((await stored(room)).players.map((player) => player.isHost)).toEqual([false, true]);
    expect(await noticesOf(room)).toEqual([
      { type: "left", name: "Host" }, { type: "host-changed", name: "Player 3" },
    ]);
  });

  it("hands the host to the next seat when nobody is online, and ends with the last one", async () => {
    const room = await lobby(2);
    expect((await leave(room, 1)).status).toBe(200);
    expect((await stored(room)).players).toMatchObject([{ name: "Player 2", isHost: true }]);
    const waiting = await connect(room);
    expect((await leave(room, 2)).status).toBe(200);
    expect(await waiting.closed).toBe(4404);
    await expectError(await room.call(`/api/rooms/${room.code}`), 404, "Room not found");
  });

  it("makes a player offline at once in a game, until they connect again", async () => {
    const room = await table(FIVE, 2);
    expect((await leave(room, 2)).status).toBe(200);
    expect(await room.connections[1].closed).toBe(4000);
    const value = await stored(room);
    expect(value.players).toHaveLength(5);
    expect(value.live.away[room.sessions[1].playerId]).toBe(0);
    expect(value.game.leader).toBe(3);
    expect(await noticesOf(room)).toEqual([
      { type: "left", name: "Player 2" }, { type: "leader-skipped", name: "Player 2" },
    ]);
    expect((await readMe(room, room.sessions[1])).playerId).toBe(room.sessions[1].playerId);
    const back = await enter(room, room.sessions[1]);
    expect(back.first.live.presence[1]).toBe("online");
    back.ws.close(1000);
    await room.connections[0].until(({ live }) => live.presence[1] === "away");
  });

  it("is still offline to the first one who comes back", async () => {
    const room = await table();
    await leave(room, 2);
    await close(room, 1, 3, 4, 5);
    const back = await enter(room, room.sessions[0]);
    expect(back.first.live.presence).toEqual(["online", "offline", "away", "away", "away"]);
  });

  it("starts the 5 minutes for the last evil player at the time of leaving", async () => {
    const room = await table();
    await toAssassination(room);
    await vanish(room, 4);
    await backdate(room, room.sessions[3], 20 * MINUTE);
    await waited(room, 20 * MINUTE);
    await leave(room, 5);
    expect((await gameOf(room)).stage).toBe("assassin");
    await waited(room, 5 * MINUTE);
    await edit(room, (value) => { value.live.left[room.sessions[4].playerId] -= 5 * MINUTE; });
    await leave(room, 2);
    expect((await gameOf(room)).ended).toEqual({ winner: "good", reason: "assassination", target: null });
  });

  it("checks the room, the session and the content", async () => {
    const room = await lobby(2);
    await expectError(await send(room.call, "ABCDEFGH", room.sessions[0], "leave", {}), 404, "Room not found");
    await expectError(await send(room.call, room.code, { token: "no" }, "leave", []), 401, "Invalid session");
    await expectError(await post(room, 1, "leave", []), 400, "Invalid request body");
    const malformed = await room.call(`/api/rooms/${room.code}/leave`, {
      method: "POST", headers: bearer(room.sessions[0]), body: "{",
    });
    await expectError(malformed, 400, "Invalid JSON");
  });

  it("adds nothing to a room nobody has connected to", async () => {
    const room = await startedRoom(5);
    expect((await leave(room, 2)).status).toBe(200);
    expect(await stored(room)).not.toHaveProperty("live");
  });
});

describe("kick", () => {
  it("removes an offline player for the host", async () => {
    const room = await lobby(5);
    room.connections = await enterAll(room);
    await vanish(room, 3);
    const response = await kick(room, 1, 3);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(await readMe(room, room.sessions[0]));
    await expectError(await leave(room, 3), 401, "Invalid session");
    expect(await names(room)).toEqual(["Host", "Player 2", "Player 4", "Player 5"]);
    expect(await noticesOf(room)).toEqual([{ type: "kicked", name: "Player 3" }]);
    expect((await join(room.call, room.code, "Player 3")).status).toBe(201);
  });

  it("is refused for anyone who is not offline, for oneself and for others than the host", async () => {
    const room = await lobby(3);
    await enter(room, room.sessions[0]);
    const second = await enter(room, room.sessions[1]);
    await expectError(await kick(room, 1, 2), 409, "Player is not offline");
    second.ws.close(1000);
    await expectError(await kick(room, 1, 3), 409, "Player is not offline");
    await expectError(await kick(room, 1, 1), 409, "Cannot remove yourself");
    await expectError(await kick(room, 2, 3), 403, "Only the host can remove a player");
    await expectError(await post(room, 1, "kick", { playerId: "nobody" }), 409, "No such player");
    await expectError(await post(room, 1, "kick", {}), 400, "playerId must be a string");
    await expectError(await send(room.call, room.code, { token: "no" }, "kick", {}), 401, "Invalid session");
    await expectError(await send(room.call, "ABCDEFGH", room.sessions[0], "kick", {}), 404, "Room not found");
    expect(await names(room)).toEqual(["Host", "Player 2", "Player 3"]);
  });

  it("is refused where nobody has ever connected, as nothing shows who is gone", async () => {
    const room = await lobby(2);
    await expectError(await kick(room, 1, 2), 409, "Player is not offline");
  });

  it("is only for the lobby", async () => {
    const room = await table();
    await vanish(room, 3);
    await expectError(await kick(room, 1, 3), 409, "Game already started");
  });
});

describe("notices", () => {
  it("name who aborted", async () => {
    const room = await table();
    await play(room, 1, "abort", { step: (await current(room)).step });
    expect(await noticesOf(room)).toEqual([{ type: "aborted", name: "Host" }]);
    expect(await stored(room)).not.toHaveProperty("stepAt");
  });
});
