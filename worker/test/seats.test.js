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

describe("placing seats anywhere on the table edge", () => {
  const AT_ERROR = "at must give every seat a place, going round the table";
  const placed = (players) => players.map(({ id, at }) => [id, at]);

  it("keeps each seat's place, puts the players in that order, and everybody gets the places", async () => {
    const room = await lobby(5);
    const connections = await enterAll(room);
    const [a, b, c, d, e] = room.sessions.map((session) => session.playerId);
    const order = [a, c, b, e, d];
    const at = [0, 0.1, 0.3, 0.55, 0.8];
    const response = await seats(room, room.host, { order, at });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(placed(body.players)).toEqual(order.map((id, i) => [id, at[i]]));
    expect(placed((await stateOf(room)).players)).toEqual(order.map((id, i) => [id, at[i]]));
    for (const connection of connections) {
      const message = await connection.until((item) => item.type === "state" && item.state.players[0].at === 0);
      expect(placed(message.state.players)).toEqual(order.map((id, i) => [id, at[i]]));
    }
  });

  it("is still only for the host and only in the lobby", async () => {
    const room = await lobby(5);
    const ids = room.sessions.map((session) => session.playerId);
    const at = [0, 0.2, 0.4, 0.6, 0.8];
    await expectError(await seats(room, room.sessions[1], { order: ids, at }), 403, "Only the host can change the seats");
    await readyAndStart(room);
    await expectError(await seats(room, room.host, { order: ids, at }), 409, "Game already started");
    expect((await stateOf(room)).players.every((player) => player.at === undefined)).toBe(true);
  });

  it("answers 400 to places that are not one number per seat, from 0 up to 1, going round", async () => {
    const room = await lobby(5);
    const ids = room.sessions.map((session) => session.playerId);
    for (const at of [
      null, "0,0.2", 5, {}, { 0: 0 }, [], [0, 0.2, 0.4, 0.6], [0, 0.2, 0.4, 0.6, 0.8, 0.9],
      [0, 0.2, 0.4, 0.6, "0.8"], [0, 0.2, 0.4, 0.6, null], [0, 0.2, 0.4, 0.6, [0.8]], [0, 0.2, 0.4, 0.6, { at: 0.8 }],
      [-0.1, 0.2, 0.4, 0.6, 0.8], [0, 0.2, 0.4, 0.6, 1], [0, 0.2, 0.4, 0.6, 1.5], [0, 0.2, 0.4, 0.6, 1e308 * 10],
      [0.2, 0, 0.4, 0.6, 0.8], [0, 0.2, 0.2, 0.6, 0.8], [0, 0.2, 0.2001, 0.6, 0.8], [0.0002, 0.2, 0.4, 0.6, 0.9999],
    ]) {
      await expectError(await seats(room, room.host, { order: ids, at }), 400, AT_ERROR);
    }
    const raw = (text) => room.call(`/api/rooms/${room.code}/seats`, { method: "POST", headers: bearer(room.host), body: text });
    await expectError(await raw(`{"order":${JSON.stringify(ids)},"at":{"__proto__":[0,0.2,0.4,0.6,0.8]}}`), 400, AT_ERROR);
    await expectError(await raw(`{"order":${JSON.stringify(ids)},"__proto__":{"at":[0,0.2,0.4,0.6,0.8]},"at":"x"}`), 400, AT_ERROR);
    // A bad order is still answered as before, whatever the places.
    await expectError(await seats(room, room.host, { order: ids.slice(0, 4), at: [0, 0.2, 0.4, 0.6] }), 400, ORDER_ERROR);
    expect((await stateOf(room)).players.every((player) => player.at === undefined)).toBe(true);
  });

  it("moves people between the places when only an order comes, so a swap keeps every place", async () => {
    const room = await lobby(5);
    const [a, b, c, d, e] = room.sessions.map((session) => session.playerId);
    expect((await seats(room, room.host, { order: [a, b, c, d, e], at: [0.05, 0.25, 0.4, 0.6, 0.85] })).status).toBe(200);
    expect((await seats(room, room.host, { order: [a, d, c, b, e] })).status).toBe(200);
    expect(placed((await stateOf(room)).players)).toEqual([[a, 0.05], [d, 0.25], [c, 0.4], [b, 0.6], [e, 0.85]]);
  });

  it("asks only those whose number changed to say they are ready again; a seat moved along without passing anyone keeps its number", async () => {
    const room = await lobby(5);
    await enterAll(room);
    for (const session of room.sessions) await send(room.call, room.code, session, "ready", { ready: true });
    const ids = room.sessions.map((session) => session.playerId);
    expect((await seats(room, room.host, { order: ids, at: [0, 0.2, 0.4, 0.6, 0.8] })).status).toBe(200);
    expect((await stateOf(room)).players.map((player) => player.ready)).toEqual([true, true, true, true, true]);
    expect((await stored(room)).live.notices.at(-1)).toMatchObject({ type: "seats-changed" });
    expect((await seats(room, room.host, { order: [ids[0], ids[2], ids[1], ids[3], ids[4]], at: [0, 0.2, 0.4, 0.6, 0.8] })).status).toBe(200);
    expect((await stateOf(room)).players.map((player) => player.ready)).toEqual([true, false, false, true, true]);
    const kept = await stored(room);
    expect((await seats(room, room.host, { order: [ids[0], ids[2], ids[1], ids[3], ids[4]], at: [0, 0.2, 0.4, 0.6, 0.8] })).status).toBe(200);
    expect((await stored(room)).live.notices).toEqual(kept.live.notices);
  });

  it("seats a newcomer in the middle of the widest gap, numbered by place; an old room just adds them at the end", async () => {
    const room = await lobby(5);
    const ids = room.sessions.map((session) => session.playerId);
    expect((await seats(room, room.host, { order: ids, at: [0, 0.1, 0.2, 0.3, 0.4] })).status).toBe(200);
    const joined = await (await join(room.call, room.code, "Newcomer")).json();
    expect(joined.players.map(({ id }) => id)).toEqual([...ids, joined.playerId]);
    expect(joined.players.at(-1).at).toBe(0.7);
    const second = await (await join(room.call, room.code, "Second")).json();
    // The widest gap is now 0.4 to 0.7; the newcomer sits at 0.55, between them in the numbering too.
    expect(placed(second.players).map(([, at]) => at)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.55, 0.7]);
    expect(second.players[5].id).toBe(second.playerId);

    const old = await lobby(5);
    const late = await (await join(old.call, old.code, "Late")).json();
    expect(late.players.at(-1).id).toBe(late.playerId);
    expect(late.players.every((player) => !("at" in player))).toBe(true);
  });

  it("keeps the places through a game and back in the lobby, and after somebody leaves", async () => {
    const room = await lobby(6);
    const ids = room.sessions.map((session) => session.playerId);
    const at = [0, 0.15, 0.3, 0.5, 0.7, 0.85];
    expect((await seats(room, room.host, { order: ids, at })).status).toBe(200);
    expect((await send(room.call, room.code, room.sessions[5], "leave", {})).status).toBe(200);
    room.sessions = room.sessions.slice(0, 5);
    expect(placed((await stateOf(room)).players)).toEqual(ids.slice(0, 5).map((id, i) => [id, at[i]]));
    await readyAndStart(room);
    expect(placed((await stateOf(room)).players)).toEqual(ids.slice(0, 5).map((id, i) => [id, at[i]]));
    await play(room, 1, "abort", { step: (await current(room)).step });
    expect(placed((await stateOf(room)).players)).toEqual(ids.slice(0, 5).map((id, i) => [id, at[i]]));
  });

  it("never lets the numbering and the places disagree, whatever comes in at once", async () => {
    for (let round = 0; round < 6; round += 1) {
      const room = await lobby(5);
      const [host, second] = room.sessions;
      const ids = room.sessions.map((session) => session.playerId);
      const order = [ids[0], ids[3], ids[1], ids[4], ids[2]];
      const requests = [
        () => seats(room, host, { order, at: [0.02, 0.2, 0.41, 0.6, 0.83] }),
        () => join(room.call, room.code, `New ${round}`),
        () => send(room.call, room.code, second, "leave", {}),
        () => seats(room, host, { order: ids }),
      ];
      const turned = requests.map((_, i) => requests[(i + round) % requests.length]);
      await Promise.all(turned.map((request) => request()));
      const players = (await stateOf(room)).players;
      expect(new Set(players.map(({ id }) => id)).size).toBe(players.length);
      expect(players.length).toBe(5);
      const ats = players.map(({ at }) => at);
      if (ats.some((value) => value !== undefined)) {
        expect(ats.every((value) => typeof value === "number")).toBe(true);
        expect(ats.every((value, i) => i === 0 || value > ats[i - 1])).toBe(true);
      }
    }
  }, 30_000);
});
