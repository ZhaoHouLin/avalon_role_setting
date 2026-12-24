// What the others are told while a seat changes phones, and what a game costs in
// storage writes.
import { describe, expect, it, vi } from "vitest";
import { BASE_RULES, client, createRoom, join, play, readMe, send, setReady, setRules, start } from "./helpers.js";
import { backdate, enter, inRoom, MINUTE, ring, stored } from "./socket.js";
import { close, eventually, table } from "./table.js";

describe("changing phones in front of the others", () => {
  it("changes nothing for them but presence, claims and notices", async () => {
    const room = await table();
    const [host, second, third] = room.sessions;
    await play(room, 1, "team", { step: 1, seats: [1, 2] });
    await play(room, 1, "vote", { step: 2, approve: true });

    // Every answer and message, to be searched for secrets afterwards.
    const answers = [];
    const call = async (path, session, body) => {
      const response = await client()(`/api/rooms/${room.code}/${path}`, {
        method: "POST", headers: session ? { Authorization: `Bearer ${session.token}` } : {}, body: JSON.stringify(body),
      });
      expect(response.status).toBeLessThan(300);
      return response.json();
    };
    const note = async (...args) => {
      const body = await call(...args);
      answers.push(JSON.stringify(body));
      return body;
    };

    const before = [];
    for (const session of room.sessions) before.push(await readMe(room, session));
    const { stepAt } = await stored(room);
    const skip = { host: stepAt + 180_000, anyone: stepAt + 360_000 };
    const live = (third, extra = {}) => ({
      presence: ["online", "online", third, "online", "online"], skip, notices: [], claims: [], ...extra,
    });

    const bystanders = [1, 4, 5];
    const listen = async (seats, expected) => {
      for (const seat of seats) {
        const message = await room.connections[seat - 1].next();
        expect(message).toEqual({
          type: "state", now: expect.any(Number), state: before[seat - 1], live: expected,
        });
      }
    };

    room.connections[2].ws.close(1000);
    await eventually(room, (value) => value.live.away[third.playerId]);
    await backdate(room, third, 2 * MINUTE);
    await ring(room);
    for (const seat of [1, 2, 4, 5]) {
      const connection = room.connections[seat - 1];
      await connection.until((message) => message.live.presence[2] === "offline");
    }

    const claim = await call("claim", null, { playerId: third.playerId });
    const shown = { id: claim.claim, name: "Player 3", check: claim.check, approvals: [], until: claim.expiresAt };
    await listen([...bystanders, 2], live("offline", { claims: [shown] }));
    await note("claim/approve", host, { claim: claim.claim });
    await listen([...bystanders, 2], live("offline", { claims: [{ ...shown, approvals: ["Host"] }] }));
    await note("claim", null, { claim: claim.claim, key: claim.key });
    await note("claim/approve", second, { claim: claim.claim });
    await listen([...bystanders, 2], live("offline", { claims: [{ ...shown, approvals: ["Host", "Player 2"] }] }));

    const granted = await call("claim", null, { claim: claim.claim, key: claim.key });
    const byPeople = {
      at: expect.any(Number), type: "seat-moved", name: "Player 3", by: ["Host", "Player 2"],
    };
    await listen([...bystanders, 2], live("away", { notices: [byPeople] }));
    const newThird = { ...third, token: granted.token };
    const phone = await enter(room, newThird);
    expect(phone.first.state).toEqual(before[2]);
    await listen([...bystanders, 2], live("online", { notices: [byPeople] }));

    const offer = await call("transfer", second, {});
    await listen([...bystanders, 2], live("online", { notices: [byPeople] }));
    const moved = await call("claim", null, { code: offer.code });
    const byCode = { at: expect.any(Number), type: "seat-moved", name: "Player 2", by: [] };
    await listen(bystanders, {
      presence: ["online", "away", "online", "online", "online"], skip, notices: [byPeople, byCode], claims: [],
    });

    // The one answer that hands each secret out is left out of the search.
    const everything = [
      ...answers,
      ...[...room.connections, phone].map((connection) => JSON.stringify(connection.inbox)),
    ].join("\n");
    const secrets = [claim.key, offer.code, granted.token, moved.token, ...room.sessions.map((session) => session.token)];
    for (const secret of secrets) {
      expect(secret).toMatch(/^[0-9a-f]{64}$/);
      expect(everything).not.toContain(secret);
    }
    // Beside its own new session, each of those two answers is the seat's /me.
    const { token: grantedToken, ...grantedView } = granted;
    const { token: movedToken, ...movedView } = moved;
    expect(grantedView).toEqual(before[2]);
    expect(movedView).toEqual(before[1]);
    expect(grantedToken).not.toBe(movedToken);
  });
});

describe("storage writes", () => {
  it("stay within 400 rows for a full game of 10 connected players", async () => {
    const rows = { put: 0, setAlarm: 0, delete: 0, deleteAll: 0 };
    const spies = [];
    // Counted on the class, so that the room's creation is included.
    await inRoom({ code: "ABCDEFGH" }, (storage) => {
      const prototype = Object.getPrototypeOf(storage);
      for (const method of Object.keys(rows)) {
        const original = prototype[method];
        spies.push(vi.spyOn(prototype, method).mockImplementation(function counted(...args) {
          rows[method] += 1;
          return original.apply(this, args);
        }));
      }
    });

    try {
      const call = client();
      const host = await createRoom(call);
      const room = { call, code: host.roomCode, sessions: [host] };
      const connections = [await enter(room, host)];
      for (let seat = 2; seat <= 10; seat += 1) {
        room.sessions.push(await (await join(call, room.code, `Player ${seat}`)).json());
        connections.push(await enter(room, room.sessions[seat - 1]));
      }
      // The game this count measures has no Lady of the Lake, which ten players get unless the host says no.
      expect((await setRules(call, room.code, host, BASE_RULES)).status).toBe(200);
      for (const session of room.sessions) expect((await setReady(call, room.code, session)).status).toBe(200);
      expect((await start(call, room.code, host)).status).toBe(200);

      const { roles } = (await stored(room)).game;
      const seats = roles.map((_, index) => index + 1);
      const evilRoles = ["mordred", "morgana", "assassin", "oberon"];
      const evil = seats.filter((seat) => evilRoles.includes(roles[seat - 1]));
      const good = seats.filter((seat) => !evil.includes(seat));
      const game = async () => (await stored(room)).game;
      const act = async (seat, action, fields) => {
        const response = await send(call, room.code, room.sessions[seat - 1], action, {
          step: (await game()).step, ...fields,
        });
        expect(response.status).toBe(200);
      };

      let proposals = 0;
      let reconnections = 0;
      const reconnect = async (seat) => {
        const session = room.sessions[seat - 1];
        connections[seat - 1].ws.close(1000);
        await eventually(room, ({ live }) => live.away[session.playerId]);
        connections[seat - 1] = await enter(room, session);
        reconnections += 1;
      };
      const poll = async (team, approve) => {
        if (reconnections < 10) await reconnect(reconnections + 1);
        await act((await game()).leader, "team", { seats: team });
        proposals += 1;
        for (const seat of seats) await act(seat, "vote", { approve });
      };

      // Rejections before each quest, the team's size, and its fail cards.
      for (const [rejections, size, fails] of [[2, 3, 0], [2, 4, 1], [2, 4, 0], [1, 5, 2], [1, 5, 0]]) {
        const team = [...evil, ...good].slice(0, size);
        for (let i = 0; i < rejections; i += 1) await poll(team, false);
        await poll(team, true);
        for (const [index, seat] of team.entries()) await act(seat, "quest", { success: index >= fails });
      }
      await act(roles.indexOf("assassin") + 1, "assassinate", { seat: roles.indexOf("percival") + 1 });

      expect(proposals).toBe(13);
      expect(reconnections).toBe(10);
      expect((await game()).ended).toMatchObject({ winner: "good", reason: "assassination" });
      const total = Object.values(rows).reduce((sum, count) => sum + count, 0);
      console.log(`storage writes for a full 10 player game: ${total} rows ${JSON.stringify(rows)}`);
      // Fewer puts than the 187 actions (create, 9 joins, rules, 10 ready, start, 13 teams, 130 votes,
      // 21 quest cards, the assassination) would mean that the count missed the room.
      expect(rows.put).toBeGreaterThanOrEqual(187);
      expect(total).toBeLessThanOrEqual(400);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  }, 60_000);
});
