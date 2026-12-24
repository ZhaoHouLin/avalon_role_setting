import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  client, createRoom, current, join, lobby, play, propose, readMe, readyAndStart, send, setReady, start, startedRoom,
  voteAll,
} from "./helpers.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const roomStub = (room) => env.ROOMS.get(env.ROOMS.idFromName(room.code));
const inRoom = (room, run) => runInDurableObject(roomStub(room), (_, state) => run(state.storage));
const storageOf = (room) => inRoom(room, async (storage) => Object.fromEntries(await storage.list()));
const alarmOf = (room) => inRoom(room, (storage) => storage.getAlarm());

// Moves the room's recorded times into the past, as if that long had gone by.
const age = (room, sinceCreated, sinceAlarmSet = sinceCreated) => inRoom(room, async (storage) => {
  const stored = await storage.get("room");
  stored.createdAt -= sinceCreated;
  stored.alarmAt -= sinceAlarmSet;
  await storage.put("room", stored);
  await storage.setAlarm(stored.alarmAt);
});

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

const votes = (room, step, approve) => Promise.all(
  room.sessions.map((session, index) => send(room.call, room.code, session, "vote", { step, approve: approve(index + 1) })),
);

async function rejectFiveTimes(room) {
  for (let i = 0; i < 5; i += 1) {
    const { quest } = await current(room);
    expect(quest).toBe(1);
    await propose(room, [1, 2]);
    await voteAll(room, 0);
  }
  return current(room);
}

describe("simultaneous actions", () => {
  it("counts all 10 votes sent at once", async () => {
    const room = await startedRoom(10);
    await propose(room, [1, 2, 3]);
    const { step } = await current(room);
    const responses = await votes(room, step, (seat) => seat <= 6);
    expect(responses.map((response) => response.status)).toEqual(Array(10).fill(200));
    const game = await current(room);
    expect(game.stage).toBe("quest");
    expect(game.history[0].votes).toEqual({
      1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: false, 8: false, 9: false, 10: false,
    });
  });

  it("counts all 5 quest cards sent at once", async () => {
    const room = await startedRoom(10);
    const evil = [];
    for (const [index, session] of room.sessions.entries()) {
      if ((await readMe(room, session)).role.allegiance === "evil") evil.push(index + 1);
    }
    // The fourth quest is the first with a team of 5. Failing the third keeps the game open.
    for (const [size, failer] of [[3, null], [4, null], [4, evil[0]]]) {
      const team = [...evil, ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((seat) => !evil.includes(seat))].slice(0, size);
      await propose(room, team);
      await voteAll(room, 10);
      const { step } = await current(room);
      for (const seat of team) await play(room, seat, "quest", { step, success: seat !== failer });
    }
    const team = [1, 2, 3, 4, 5];
    await propose(room, team);
    await voteAll(room, 10);
    const { step } = await current(room);
    const responses = await Promise.all(
      team.map((seat) => send(room.call, room.code, room.sessions[seat - 1], "quest", { step, success: true })),
    );
    expect(responses.map((response) => response.status)).toEqual(Array(5).fill(200));
    const { results, stage } = await current(room);
    expect(results[3]).toEqual({ quest: 4, team, successes: 5, fails: 0, success: true });
    expect(stage).toBe("assassin");
  });

  it("takes only one of two simultaneous votes from the same player", async () => {
    const room = await startedRoom(5);
    await propose(room, [1, 2]);
    const { step } = await current(room);
    const vote = () => send(room.call, room.code, room.sessions[2], "vote", { step, approve: true });
    const responses = await Promise.all([vote(), vote()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect((await current(room)).voted).toEqual([3]);
  });
});

describe.each(["abort", "rematch"])("%s", (action) => {
  // A game in the only state in which the action is allowed.
  async function readyFor() {
    const room = await startedRoom(5);
    if (action === "rematch") await rejectFiveTimes(room);
    else await propose(room, [1, 2]);
    return { room, step: (await current(room)).step };
  }

  it("returns the same players to the lobby with no roles or game left", async () => {
    const { room, step } = await readyFor();
    const body = await play(room, 1, action, { step });
    const players = room.sessions.map((session, index) => ({
      id: session.playerId, name: index ? `Player ${index + 1}` : "Host", ready: false, isHost: index === 0,
    }));
    const rules = { roles: ["percival", "morgana"], lady: false, lancelot: 1, custom: { roles: false, lady: false } };
    const lobbyView = { roomCode: room.code, phase: "lobby", table: "round", players, rules };
    expect(body).toEqual({ ...lobbyView, playerId: room.host.playerId, role: null, game: null });
    for (const session of room.sessions) {
      expect(await readMe(room, session)).toEqual({ ...lobbyView, playerId: session.playerId, role: null, game: null });
    }
    const dump = await storageOf(room);
    expect(Object.keys(dump)).toEqual(["room"]);
    expect(Object.keys(dump.room).sort())
      .toEqual(["alarmAt", "budgets", "createdAt", "joins", "nextStep", "phase", "players", "roomCode", "table", "writes"]);
    for (const player of dump.room.players) {
      expect(Object.keys(player).filter((key) => key !== "source").sort()).toEqual(["id", "isHost", "name", "ready", "token"]);
    }
    expect((await join(room.call, room.code, "Newcomer")).status).toBe(201);
  });

  it("is only for the host, with the current step", async () => {
    const { room, step } = await readyFor();
    const before = await storageOf(room);
    const message = `Only the host can ${action} the game`;
    await expectError(await send(room.call, room.code, room.sessions[1], action, { step }), 403, message);
    for (const wrong of [step - 1, step + 1]) {
      await expectError(await send(room.call, room.code, room.host, action, { step: wrong }), 409, "The game has moved on");
    }
    expect(await storageOf(room)).toEqual(before);
  });

  it("keeps counting steps, so that nothing late reaches the next game", async () => {
    const { room, step } = await readyFor();
    await play(room, 1, action, { step });
    await readyAndStart(room);
    const fresh = await current(room);
    expect(fresh.step).toBe(step + 1);
    expect(fresh).toMatchObject({ stage: "team", quest: 1, rejects: 0, history: [], results: [], ended: null });
    for (let old = 1; old <= step; old += 1) {
      const late = await send(room.call, room.code, room.sessions[fresh.leader - 1], "team", { step: old, seats: [1, 2] });
      await expectError(late, 409, "The game has moved on");
    }
    await propose(room, [1, 2]);
    await expectError(await send(room.call, room.code, room.host, "vote", { step, approve: true }), 409, "The game has moved on");
    expect((await current(room)).voted).toEqual([]);
  });
});

describe("stage of abort and rematch", () => {
  it("allows abort only before the end and rematch only after it", async () => {
    const room = await startedRoom(5);
    const running = await current(room);
    await expectError(
      await send(room.call, room.code, room.host, "rematch", { step: running.step }), 409, "The game is not over yet",
    );
    const over = await rejectFiveTimes(room);
    expect(over.ended).toEqual({ winner: "evil", reason: "rejects", target: null });
    await expectError(
      await send(room.call, room.code, room.host, "abort", { step: over.step }), 409, "The game is already over",
    );
  });
});

describe("how long a room is kept", () => {
  // The alarm must be the given time from now, give or take the length of the test itself.
  async function expectAlarmIn(room, duration) {
    const left = (await alarmOf(room)) - Date.now();
    expect(left).toBeGreaterThan(duration - 10 * SECOND);
    expect(left).toBeLessThanOrEqual(duration + SECOND);
  }

  it("is 6 hours from the last action, whichever action that was", async () => {
    const room = await lobby(4);
    await expectAlarmIn(room, 6 * HOUR);
    const later = async (run) => {
      await age(room, HOUR);
      await expectAlarmIn(room, 5 * HOUR);
      await run();
      await expectAlarmIn(room, 6 * HOUR);
    };

    await later(async () => {
      const response = await join(room.call, room.code, "Player 5");
      expect(response.status).toBe(201);
      room.sessions.push(await response.json());
    });
    await later(async () => expect((await setReady(room.call, room.code, room.host)).status).toBe(200));
    for (const session of room.sessions) await setReady(room.call, room.code, session);
    await later(async () => expect((await start(room.call, room.code, room.host)).status).toBe(200));
    const { step, leader } = await current(room);
    await later(() => play(room, leader, "team", { step, seats: [1, 2] }));
    await later(() => play(room, 1, "vote", { step: step + 1, approve: true }));
    await later(async () => play(room, 1, "abort", { step: (await current(room)).step }));
  });

  it("is extended by the quest, the assassination and a rematch too", async () => {
    const room = await startedRoom(5);
    const seats = [];
    for (const [index, session] of room.sessions.entries()) seats[index] = (await readMe(room, session)).role.id;
    const later = async (run) => {
      await age(room, HOUR);
      await run();
      await expectAlarmIn(room, 6 * HOUR);
    };
    for (const team of [[1, 2], [1, 2, 3]]) {
      await propose(room, team);
      await voteAll(room, 5);
      const { step } = await current(room);
      for (const seat of team) await later(() => play(room, seat, "quest", { step, success: true }));
    }
    await propose(room, [1, 2]);
    await voteAll(room, 5);
    const { step } = await current(room);
    for (const seat of [1, 2]) await play(room, seat, "quest", { step, success: true });
    const assassin = seats.indexOf("assassin") + 1;
    const target = seats.indexOf("percival") + 1;
    await later(async () => play(room, assassin, "assassinate", { step: (await current(room)).step, seat: target }));
    await later(async () => play(room, 1, "rematch", { step: (await current(room)).step }));
  });

  it("never passes 24 hours from creation", async () => {
    const room = await lobby(1);
    const created = (await storageOf(room)).room.createdAt;
    await age(room, 23 * HOUR, 2 * HOUR);
    expect((await join(room.call, room.code, "Late")).status).toBe(201);
    expect(await alarmOf(room)).toBe(created - 23 * HOUR + 24 * HOUR);
    await age(room, 30 * 60 * SECOND);
    const capped = await alarmOf(room);
    expect((await join(room.call, room.code, "Later")).status).toBe(201);
    expect(await alarmOf(room)).toBe(capped);
  });

  // A request sent over and over must not be a write each time.
  it("is not rewritten by actions less than 10 minutes apart", async () => {
    const room = await lobby(1);
    const first = await alarmOf(room);
    expect((await join(room.call, room.code, "Second")).status).toBe(201);
    expect(await alarmOf(room)).toBe(first);
    await age(room, 9 * MINUTE);
    expect((await join(room.call, room.code, "Third")).status).toBe(201);
    expect(await alarmOf(room)).toBe(first - 9 * MINUTE);
    await age(room, 2 * MINUTE);
    expect((await join(room.call, room.code, "Fourth")).status).toBe(201);
    await expectAlarmIn(room, 6 * HOUR);
    const dump = await storageOf(room);
    expect(Object.keys(dump)).toEqual(["room"]);
    expect(dump.room.alarmAt).toBe(await alarmOf(room));
  });

  it("is not extended by reading or by a refused action", async () => {
    const call = client();
    const host = await createRoom(call);
    const room = { call, host, code: host.roomCode, sessions: [host] };
    await age(room, HOUR);
    const before = await alarmOf(room);
    await readMe(room, host);
    expect((await call(`/api/rooms/${room.code}`)).status).toBe(200);
    expect((await start(call, room.code, host)).status).toBe(409);
    expect((await send(call, room.code, host, "vote", { step: 1, approve: true })).status).toBe(409);
    expect(await alarmOf(room)).toBe(before);
  });
});
