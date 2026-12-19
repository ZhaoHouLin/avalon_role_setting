import { describe, expect, it } from "vitest";
import {
  bearer, client, current, join, lobby, play, readMe, readyAndStart, send, voteAll,
} from "./helpers.js";
import { edit, enterAll, stored } from "./socket.js";
import { vanish } from "./table.js";
import { overMiddle, seatPositions, SEAT_BOUNDS } from "../../app/utils/table-view.js";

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

describe("placing seats anywhere around the table", () => {
  const SPOTS_ERROR = "spots must give every seat its own place in the table box, x and y from 0 to 1";
  // Clockwise from straight up about the middle of the box, as drawn (the box is 1.3 times as tall as wide).
  const angle = ([x, y]) => { const a = Math.atan2(x - 0.5, (0.5 - y) * 1.3); return a < 0 ? a + 2 * Math.PI : a; };
  const where = (players) => players.map(({ id, x, y }) => [id, x, y]);
  // A seat tag on the smallest table drawn: 69 × 77 px in a 310 × 403 px box.
  const apart = (a, b) => Math.abs(a.x - b.x) * 310 >= 69 || Math.abs(a.y - b.y) * 403 >= 77;

  it("keeps each seat where the host put it, goes round them clockwise from straight up, and everybody gets it", async () => {
    const room = await lobby(5);
    const connections = await enterAll(room);
    const [a, b, c, d, e] = room.sessions.map((session) => session.playerId);
    const spots = { [a]: [0.5, 0.08], [b]: [0.15, 0.5], [c]: [0.85, 0.5], [d]: [0.5, 0.92], [e]: [0.8, 0.15] };
    const response = await seats(room, room.host, { order: [a, b, c, d, e], spots: [a, b, c, d, e].map((id) => spots[id]) });
    expect(response.status).toBe(200);
    const want = [a, e, c, d, b].map((id) => [id, ...spots[id]]);
    expect(where((await response.json()).players)).toEqual(want);
    expect(where((await stateOf(room)).players)).toEqual(want);
    for (const connection of connections) {
      const message = await connection.until((item) => item.type === "state" && item.state.players[1].id === e);
      expect(where(message.state.players)).toEqual(want);
    }
  });

  it("is only for the host and only in the lobby", async () => {
    const room = await lobby(5);
    const ids = room.sessions.map((session) => session.playerId);
    const spots = [[0.5, 0.1], [0.85, 0.3], [0.85, 0.7], [0.15, 0.7], [0.15, 0.3]];
    await expectError(await seats(room, room.sessions[1], { order: ids, spots }), 403, "Only the host can change the seats");
    await readyAndStart(room);
    await expectError(await seats(room, room.host, { order: ids, spots }), 409, "Game already started");
    expect((await stateOf(room)).players.every((player) => !("x" in player) && !("y" in player))).toBe(true);
  });

  it("answers 400 to places that are not one pair of numbers from 0 to 1 per seat, each its own", async () => {
    const room = await lobby(5);
    const ids = room.sessions.map((session) => session.playerId);
    const good = [[0.5, 0.1], [0.85, 0.3], [0.85, 0.7], [0.15, 0.7], [0.15, 0.3]];
    const one = (spot) => [...good.slice(0, 4), spot];
    for (const spots of [
      null, "0.5,0.1", 5, {}, { 0: [0.5, 0.1] }, [], good.slice(0, 4), [...good, [0.5, 0.5]],
      one(null), one(0.5), one("0.5,0.5"), one({ x: 0.5, y: 0.5 }), one([0.5]), one([0.5, 0.5, 0.5]),
      one(["0.5", 0.5]), one([0.5, null]), one([-0.01, 0.5]), one([0.5, 1.01]), one([1e308 * 10, 0.5]), one([[0.5], 0.5]),
      one([0.85, 0.3]),
    ]) {
      await expectError(await seats(room, room.host, { order: ids, spots }), 400, SPOTS_ERROR);
    }
    const raw = (text) => room.call(`/api/rooms/${room.code}/seats`, { method: "POST", headers: bearer(room.host), body: text });
    await expectError(await raw(`{"order":${JSON.stringify(ids)},"spots":{"__proto__":${JSON.stringify(good)}}}`), 400, SPOTS_ERROR);
    await expectError(await raw(`{"order":${JSON.stringify(ids)},"__proto__":{"spots":${JSON.stringify(good)}},"spots":"x"}`), 400, SPOTS_ERROR);
    await expectError(await raw(`{"order":${JSON.stringify(ids)},"spots":[[0.5,0.1],[0.85,0.3],[0.85,0.7],[0.15,0.7],[1e999,0.3]]}`), 400, SPOTS_ERROR);
    // A bad order is still answered as before, whatever the places.
    await expectError(await seats(room, room.host, { order: ids.slice(0, 4), spots: good.slice(0, 4) }), 400, ORDER_ERROR);
    expect((await stateOf(room)).players.every((player) => !("x" in player))).toBe(true);
  });

  it("moves people between the places when only an order comes, so a swap keeps every place", async () => {
    const room = await lobby(5);
    const [a, b, c, d, e] = room.sessions.map((session) => session.playerId);
    const spots = [[0.5, 0.1], [0.85, 0.3], [0.85, 0.7], [0.15, 0.7], [0.15, 0.3]];
    expect((await seats(room, room.host, { order: [a, b, c, d, e], spots })).status).toBe(200);
    expect((await seats(room, room.host, { order: [a, d, c, b, e] })).status).toBe(200);
    expect(where((await stateOf(room)).players)).toEqual([a, d, c, b, e].map((id, i) => [id, ...spots[i]]));
  });

  it("asks only those who now come at another turn to say they are ready again; a seat moved without passing anyone keeps everybody ready", async () => {
    const room = await lobby(5);
    await enterAll(room);
    for (const session of room.sessions) await send(room.call, room.code, session, "ready", { ready: true });
    const ids = room.sessions.map((session) => session.playerId);
    const spots = [[0.5, 0.1], [0.85, 0.3], [0.85, 0.7], [0.15, 0.7], [0.15, 0.3]];
    expect((await seats(room, room.host, { order: ids, spots })).status).toBe(200);
    expect((await stateOf(room)).players.map((player) => player.ready)).toEqual([true, true, true, true, true]);
    expect((await stored(room)).live.notices.at(-1)).toMatchObject({ type: "seats-changed" });
    // Seat 2 moved further down the right side, still before seat 3: nobody's turn changes.
    const nudged = spots.map((spot, i) => (i === 1 ? [0.88, 0.45] : spot));
    expect((await seats(room, room.host, { order: ids, spots: nudged })).status).toBe(200);
    expect((await stateOf(room)).players.map((player) => player.ready)).toEqual([true, true, true, true, true]);
    // Seat 2 moved to the left, past seats 3 and 4.
    const passed = spots.map((spot, i) => (i === 1 ? [0.12, 0.5] : spot));
    expect((await seats(room, room.host, { order: ids, spots: passed })).status).toBe(200);
    const state = await stateOf(room);
    expect(state.players.map((player) => player.id)).toEqual([ids[0], ids[2], ids[3], ids[1], ids[4]]);
    expect(state.players.map((player) => player.ready)).toEqual([true, false, false, false, true]);
    const kept = await stored(room);
    expect((await seats(room, room.host, { order: state.players.map((p) => p.id), spots: state.players.map((p) => [p.x, p.y]) })).status).toBe(200);
    expect((await stored(room)).live.notices).toEqual(kept.live.notices);
  });

  it("seats a newcomer where nobody is in the way, in turn by the angle; an old room just adds them at the end", async () => {
    const room = await lobby(5);
    const ids = room.sessions.map((session) => session.playerId);
    // Everybody crowded on the right half.
    const spots = [[0.5, 0.1], [0.85, 0.25], [0.85, 0.5], [0.85, 0.75], [0.5, 0.9]];
    expect((await seats(room, room.host, { order: ids, spots })).status).toBe(200);
    for (const name of ["New A", "New B", "New C"]) {
      const joined = await (await join(room.call, room.code, name)).json();
      const me = joined.players.find((player) => player.id === joined.playerId);
      expect(me.x).toBeGreaterThanOrEqual(0);
      expect(me.x).toBeLessThanOrEqual(1);
      for (const other of joined.players) if (other !== me) expect(apart(me, other), `${name} next to ${other.name}`).toBe(true);
      const angles = joined.players.map((player) => angle([player.x, player.y]));
      expect(angles.every((value, i) => i === 0 || value >= angles[i - 1])).toBe(true);
    }
    const old = await lobby(5);
    const late = await (await join(old.call, old.code, "Late")).json();
    expect(late.players.at(-1).id).toBe(late.playerId);
    expect(late.players.every((player) => !("x" in player) && !("y" in player))).toBe(true);
  });

  it("keeps the places through a game and back in the lobby, and after somebody leaves", async () => {
    const room = await lobby(6);
    const ids = room.sessions.map((session) => session.playerId);
    const spots = [[0.5, 0.1], [0.85, 0.25], [0.85, 0.75], [0.5, 0.9], [0.15, 0.75], [0.15, 0.25]];
    expect((await seats(room, room.host, { order: ids, spots })).status).toBe(200);
    expect((await send(room.call, room.code, room.sessions[5], "leave", {})).status).toBe(200);
    room.sessions = room.sessions.slice(0, 5);
    const want = ids.slice(0, 5).map((id, i) => [id, ...spots[i]]);
    expect(where((await stateOf(room)).players)).toEqual(want);
    await readyAndStart(room);
    expect(where((await stateOf(room)).players)).toEqual(want);
    await play(room, 1, "abort", { step: (await current(room)).step });
    expect(where((await stateOf(room)).players)).toEqual(want);
  });

  it("never lets the turn order and the places disagree, whatever comes in at once", async () => {
    for (let round = 0; round < 6; round += 1) {
      const room = await lobby(5);
      const [host, second] = room.sessions;
      const ids = room.sessions.map((session) => session.playerId);
      const requests = [
        () => seats(room, host, { order: ids, spots: [[0.12, 0.6], [0.5, 0.1], [0.88, 0.4], [0.6, 0.9], [0.3, 0.88]] }),
        () => join(room.call, room.code, `New ${round}`),
        () => send(room.call, room.code, second, "leave", {}),
        () => seats(room, host, { order: [...ids].reverse() }),
      ];
      const turned = requests.map((_, i) => requests[(i + round) % requests.length]);
      await Promise.all(turned.map((request) => request()));
      const players = (await stateOf(room)).players;
      expect(new Set(players.map(({ id }) => id)).size).toBe(players.length);
      expect(players.length).toBe(5);
      if (players.some((player) => "x" in player)) {
        expect(players.every((player) => typeof player.x === "number" && typeof player.y === "number")).toBe(true);
        const angles = players.map((player) => angle([player.x, player.y]));
        expect(angles.every((value, i) => i === 0 || value >= angles[i - 1])).toBe(true);
      }
    }
  }, 30_000);
});

describe("a newcomer never sits on anybody", () => {
  // A seat tag: 69 × 77 px on the smallest table drawn, 310 × 403 px.
  const apart = (a, b) => Math.abs(a.x - b.x) * 310 >= 69 || Math.abs(a.y - b.y) * 403 >= 77;
  const fair = (p) => p.x * 100 >= SEAT_BOUNDS.left && p.x * 100 <= SEAT_BOUNDS.right && p.y * 100 >= SEAT_BOUNDS.top && p.y * 100 <= SEAT_BOUNDS.bottom && !overMiddle({ x: p.x * 100, y: p.y * 100 });
  const angle = ({ x, y }) => { const a = Math.atan2(x - 0.5, (0.5 - y) * 1.3); return a < 0 ? a + 2 * Math.PI : a; };
  const usual = (n, shape) => seatPositions(n, shape).map(({ x, y }) => [x / 100, y / 100]);

  for (const shape of ["round", "square"]) {
    it(`on a ${shape} table, after the host moved one seat a little, everybody who joins up to 10 gets a place clear of the others`, async () => {
      for (let n = 5; n <= 9; n += 1) {
        const room = await lobby(n);
        await edit(room, (value) => { value.table = shape; });
        const ids = room.sessions.map((session) => session.playerId);
        // The usual places, the top seat moved 10 px aside: every place is now kept.
        const spots = usual(n, shape).map(([x, y], i) => (i === 0 ? [x + 10 / 310, y] : [x, y]));
        expect((await seats(room, room.host, { order: ids, spots })).status, `${shape} ${n}`).toBe(200);
        for (let k = n; k < 10; k += 1) {
          const joined = await join(room.call, room.code, `New ${k}`);
          expect(joined.status).toBe(201);
          const players = (await joined.json()).players;
          const me = players.find((player) => player.name === `New ${k}`);
          expect(typeof me.x === "number" && typeof me.y === "number", `${shape} ${n}→${k + 1}`).toBe(true);
          expect(fair(me), `${shape} ${n}→${k + 1}: ${JSON.stringify(me)}`).toBe(true);
          for (const other of players) if (other !== me) expect(apart(me, other), `${shape} ${n}→${k + 1}: ${me.name} on ${other.name}`).toBe(true);
          const angles = players.map(angle);
          expect(angles.every((value, i) => i === 0 || value >= angles[i - 1])).toBe(true);
        }
      }
    }, 60_000);
  }

  it("a 9-player room moved once still seats the 10th player clear of everybody", async () => {
    for (const shape of ["round", "square"]) {
      const room = await lobby(9);
      await edit(room, (value) => { value.table = shape; });
      const ids = room.sessions.map((session) => session.playerId);
      const spots = usual(9, shape).map(([x, y], i) => (i === 0 ? [x + 10 / 310, y] : [x, y]));
      expect((await seats(room, room.host, { order: ids, spots })).status).toBe(200);
      const players = (await (await join(room.call, room.code, "Tenth")).json()).players;
      const me = players.find((player) => player.name === "Tenth");
      expect(players.filter((other) => other !== me).every((other) => apart(me, other)), `${shape}: ${JSON.stringify(me)}`).toBe(true);
    }
  });

  it("when there is no clear place anywhere, the table goes back to the usual ring in the same turn order, the newcomer last", async () => {
    const room = await lobby(9);
    const ids = room.sessions.map((session) => session.playerId);
    // Three by three across the whole table: no place is clear of all of them.
    const grid = [0.17, 0.5, 0.83].flatMap((y) => [0.2, 0.5, 0.8].map((x) => [x, y]));
    const order = grid.map((spot, i) => ({ id: ids[i], a: angle({ x: spot[0], y: spot[1] }), r: Math.hypot(spot[0] - 0.5, (spot[1] - 0.5) * 1.3) }))
      .sort((p, q) => p.a - q.a || p.r - q.r).map((p) => p.id);
    expect((await seats(room, room.host, { order: ids, spots: grid })).status).toBe(200);
    expect(idsOf((await stateOf(room)).players)).toEqual(order);
    const joined = await join(room.call, room.code, "Tenth");
    expect(joined.status).toBe(201);
    const players = (await joined.json()).players;
    expect(players.every((player) => !("x" in player) && !("y" in player))).toBe(true);
    expect(idsOf(players)).toEqual([...order, players.at(-1).id]);
    expect(players.at(-1).name).toBe("Tenth");
  });
});
