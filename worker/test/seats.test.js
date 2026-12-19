import { describe, expect, it } from "vitest";
import {
  bearer, client, current, join, lobby, play, readMe, readyAndStart, send, voteAll,
} from "./helpers.js";
import { edit, enterAll, stored } from "./socket.js";
import { vanish } from "./table.js";

const seats = (room, session, body) => send(room.call, room.code, session, "seats", body);
const idsOf = (players) => players.map((player) => player.id);
const stateOf = async (room) => (await room.call(`/api/rooms/${room.code}`)).json();
const ORDER_ERROR = "order must list every player exactly once";

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

// Puts the sessions in the order of the seats, so that sessions[i] is seat i + 1 again.
function follow(room, order) {
  const byId = new Map(room.sessions.map((session) => [session.playerId, session]));
  room.sessions = order.map((id) => byId.get(id));
}

describe("changing the seats", () => {
  it("lets the host put the players in a new order, which every connection gets at once", async () => {
    const room = await lobby(5);
    const connections = await enterAll(room);
    const [a, b, c, d, e] = room.sessions.map((session) => session.playerId);
    const order = [a, d, b, e, c];
    const response = await seats(room, room.host, { order });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(idsOf(body.players)).toEqual(order);
    expect(body.playerId).toBe(a);
    expect(idsOf((await stateOf(room)).players)).toEqual(order);
    for (const connection of connections) {
      const message = await connection.until((item) => item.type === "state" && item.state.players[1].id === d);
      expect(idsOf(message.state.players)).toEqual(order);
      expect(message.live.notices.at(-1)).toMatchObject({ type: "seats-changed", name: "Host" });
    }
    // Everybody keeps the same seat token and identity, now at the new seat.
    for (const session of room.sessions) {
      const me = await readMe(room, session);
      expect(me.playerId).toBe(session.playerId);
      expect(me.players.findIndex((player) => player.id === session.playerId)).toBe(order.indexOf(session.playerId));
    }
  });

  it("is refused to anybody but the host, and changes nothing", async () => {
    const room = await lobby(5);
    const before = idsOf((await stateOf(room)).players);
    const order = [...before].reverse();
    await expectError(await seats(room, room.sessions[1], { order }), 403, "Only the host can change the seats");
    await expectError(await seats(room, { token: "0".repeat(64) }, { order }), 401, "Invalid session");
    await expectError(await seats({ ...room, code: "ABCDEFGH" }, room.host, { order }), 404, "Room not found");
    expect(idsOf((await stateOf(room)).players)).toEqual(before);
  });

  it("works only in the lobby: refused during a game, allowed again after an abort or a rematch", async () => {
    const room = await lobby(5);
    await readyAndStart(room);
    const before = idsOf((await stateOf(room)).players);
    await expectError(await seats(room, room.host, { order: [...before].reverse() }), 409, "Game already started");
    expect(idsOf((await stateOf(room)).players)).toEqual(before);

    await play(room, 1, "abort", { step: (await current(room)).step });
    const reversed = [...before].reverse();
    expect((await seats(room, room.host, { order: reversed })).status).toBe(200);
    expect(idsOf((await stateOf(room)).players)).toEqual(reversed);

    follow(room, reversed);
    await readyAndStart({ ...room, sessions: [room.host, ...room.sessions.filter((session) => session !== room.host)] });
    await edit(room, (value) => { value.game.stage = "over"; });
    const host = room.host;
    await expectError(await seats(room, host, { order: before }), 409, "Game already started");
    expect((await send(room.call, room.code, host, "rematch", { step: (await readMe(room, host)).game.step })).status).toBe(200);
    expect((await seats(room, host, { order: before })).status).toBe(200);
    expect(idsOf((await stateOf(room)).players)).toEqual(before);
  });

  it("makes the deal, the leader and every next leader follow the new order", async () => {
    const room = await lobby(5);
    const order = [4, 0, 3, 1, 2].map((index) => room.sessions[index].playerId);
    expect((await seats(room, room.host, { order })).status).toBe(200);
    follow(room, order);
    await readyAndStart({ ...room, sessions: [room.host, ...room.sessions.filter((session) => session !== room.host)] });
    for (const [index, session] of room.sessions.entries()) {
      expect((await readMe(room, session)).role.seat).toBe(index + 1);
    }
    let { leader, step } = await current(room);
    for (let round = 0; round < 3; round += 1) {
      // Only the session now sitting in the leader's seat may name the team.
      const team = [1, 2];
      const wrong = room.sessions[leader % 5];
      expect((await send(room.call, room.code, wrong, "team", { step, seats: team })).status).not.toBe(200);
      await play(room, leader, "team", { step, seats: team });
      await voteAll(room, 0);
      const next = await current(room);
      expect(next.leader).toBe((leader % 5) + 1);
      expect((await stateOf(room)).players[next.leader - 1].id).toBe(order[leader % 5]);
      ({ leader, step } = next);
    }
  });

  it("passes an offline leader's turn to the next seat in the new order", async () => {
    const room = await lobby(5);
    const order = [0, 3, 1, 4, 2].map((index) => room.sessions[index].playerId);
    expect((await seats(room, room.host, { order })).status).toBe(200);
    follow(room, order);
    await readyAndStart({ ...room, sessions: [room.host, ...room.sessions.filter((session) => session !== room.host)] });
    await edit(room, (value) => { value.game.leader = 2; });
    room.connections = await enterAll(room);
    await vanish(room, 2);
    const value = await stored(room);
    expect(value.game.leader).toBe(3);
    expect(value.players[2].id).toBe(order[2]);
    expect(value.live.notices.filter(({ type }) => type === "leader-skipped").map(({ name }) => name)).toEqual(["Player 4"]);
    expect(value.players[2].name).toBe("Player 2");
  });

  it("hands the host on to the next seat in the new order", async () => {
    const room = await lobby(5);
    const order = [0, 4, 1, 2, 3].map((index) => room.sessions[index].playerId);
    expect((await seats(room, room.host, { order })).status).toBe(200);
    expect((await send(room.call, room.code, room.host, "leave", {})).status).toBe(200);
    const state = await stateOf(room);
    expect(state.players.find((player) => player.isHost).id).toBe(order[1]);
  });

  it("asks only the players who moved to say they are ready again, and leaves an unchanged order alone", async () => {
    const room = await lobby(5);
    await enterAll(room);
    for (const session of room.sessions) {
      expect((await send(room.call, room.code, session, "ready", { ready: true })).status).toBe(200);
    }
    const before = idsOf((await stateOf(room)).players);
    const order = [before[0], before[3], before[2], before[1], before[4]];
    expect((await seats(room, room.host, { order })).status).toBe(200);
    expect((await stateOf(room)).players.map((player) => player.ready)).toEqual([true, false, true, false, true]);

    const kept = await stored(room);
    expect((await seats(room, room.host, { order })).status).toBe(200);
    const after = await stored(room);
    expect(after.players).toEqual(kept.players);
    expect(after.live.notices).toEqual(kept.live.notices);
  });

  it("answers 400 to any order that is not every player exactly once, and changes nothing", async () => {
    const room = await lobby(5);
    const ids = room.sessions.map((session) => session.playerId);
    const before = idsOf((await stateOf(room)).players);
    const raw = (text) => room.call(`/api/rooms/${room.code}/seats`, { method: "POST", headers: bearer(room.host), body: text });
    await expectError(await raw("{"), 400, "Invalid JSON");
    await expectError(await raw(""), 400, "Invalid JSON");
    await expectError(await raw(JSON.stringify(ids)), 400, "Invalid request body");
    await expectError(await raw("null"), 400, "Invalid request body");
    for (const order of [
      undefined, null, "abc", 5, { 0: ids[0] }, [],
      ids.slice(0, 4),
      [...ids, ids[0]],
      [ids[0], ids[0], ids[1], ids[2], ids[3]],
      [...ids.slice(0, 4), "someone-else"],
      [...ids.slice(0, 4), 1],
      [...ids.slice(0, 4), [ids[4]]],
      [...ids.slice(0, 4), null],
      [...ids, "someone-else"],
      ids.map((id) => id.toUpperCase()),
      ["__proto__", ...ids.slice(1)],
    ]) {
      await expectError(await seats(room, room.host, order === undefined ? {} : { order }), 400, ORDER_ERROR);
    }
    // Too long to be read at all.
    const long = await raw(JSON.stringify({ order: ids, pad: "x".repeat(5000) }));
    expect(long.status).toBe(413);
    expect(idsOf((await stateOf(room)).players)).toEqual(before);
  });

  it("loses or doubles nobody when the seats change while players join, leave and move to a new phone", async () => {
    for (let round = 0; round < 8; round += 1) {
      const room = await lobby(6);
      const [host, , third, fourth] = room.sessions;
      const offer = await (await send(room.call, room.code, fourth, "transfer", {})).json();
      const original = room.sessions.map((session) => session.playerId);
      const order = [0, 5, 4, 3, 2, 1].map((index) => original[index]);
      const requests = [
        () => seats(room, host, { order }),
        () => join(room.call, room.code, `New ${round}`),
        () => send(room.call, room.code, third, "leave", {}),
        () => client()(`/api/rooms/${room.code}/claim`, { method: "POST", body: JSON.stringify({ code: offer.code }) }),
      ];
      // A different interleaving each round.
      const turned = requests.map((_, i) => requests[(i + round) % requests.length]);
      const responses = await Promise.all(turned.map((request) => request()));
      const byKind = Object.fromEntries(turned.map((request, i) => [requests.indexOf(request), responses[i]]));
      expect([200, 400]).toContain(byKind[0].status);
      expect(byKind[1].status).toBe(201);
      expect(byKind[2].status).toBe(200);
      expect(byKind[3].status).toBe(200);
      const joined = (await byKind[1].json()).playerId;
      const moved = await byKind[3].json();

      const got = idsOf((await stateOf(room)).players);
      expect(new Set(got).size).toBe(got.length);
      const kept = (list) => list.filter((id) => id !== third.playerId);
      // Either the new order went first, or somebody came or went first and the stale order was refused.
      const expected = byKind[0].status === 200 ? [...kept(order), joined] : [...kept(original), joined];
      expect(got).toEqual(expected);
      // The player who moved phones is still the same player, with only the new token.
      expect(moved.playerId).toBe(fourth.playerId);
      expect((await readMe(room, moved)).playerId).toBe(fourth.playerId);
      expect((await room.call(`/api/rooms/${room.code}/me`, { headers: bearer(fourth) })).status).toBe(401);
    }
  }, 30_000);
});
