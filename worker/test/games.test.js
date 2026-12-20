import { describe, expect, it } from "vitest";
import {
  bearer, client, current, lobby, play, propose, readMe, readyAndStart, send, startedRoom, voteAll,
} from "./helpers.js";

// Expected values are written out here instead of being taken from the game code.
const TEAM_SIZES = { 5: [2, 3, 2, 3, 3], 10: [3, 4, 4, 5, 5] };
const FAILS_NEEDED = { 5: [1, 1, 1, 1, 1], 10: [1, 1, 1, 2, 1] };
const EVIL = ["morgana", "mordred", "assassin", "oberon"];

async function table(playerCount) {
  const room = await startedRoom(playerCount);
  const roles = [];
  for (const session of room.sessions) roles.push((await readMe(room, session)).role.id);
  const { leader } = await current(room);
  expect(leader).toBeGreaterThanOrEqual(1);
  expect(leader).toBeLessThanOrEqual(playerCount);
  const seats = roles.map((_, index) => index + 1);
  const evil = seats.filter((seat) => EVIL.includes(roles[seat - 1]));
  const good = seats.filter((seat) => !evil.includes(seat));
  return { ...room, roles, evil, good, firstLeader: leader, seatOf: (id) => roles.indexOf(id) + 1 };
}

// Evil players first, so that enough of them are aboard to fail the quest.
const teamFor = (room, quest) => [...room.evil, ...room.good].slice(0, TEAM_SIZES[room.roles.length][quest - 1]);

// Proposes, passes and plays one quest; "s" succeeds and "f" fails it.
async function playQuest(room, outcome) {
  const { quest, teamSize, failsNeeded } = await current(room);
  expect(teamSize).toBe(TEAM_SIZES[room.roles.length][quest - 1]);
  expect(failsNeeded).toBe(FAILS_NEEDED[room.roles.length][quest - 1]);
  const team = teamFor(room, quest);
  await propose(room, team);
  await voteAll(room, room.roles.length);
  const { step } = await current(room);
  let fails = outcome === "f" ? failsNeeded : 0;
  let body;
  for (const seat of team) {
    const fail = fails > 0 && room.evil.includes(seat);
    if (fail) fails -= 1;
    body = await play(room, seat, "quest", { step, success: !fail });
  }
  expect(fails).toBe(0);
  return body.game;
}

async function reject(room) {
  const { quest } = await current(room);
  await propose(room, teamFor(room, quest));
  return (await voteAll(room, 0)).game;
}

async function assassinate(room, target) {
  const { step } = await current(room);
  return (await play(room, room.seatOf("assassin"), "assassinate", { step, seat: target })).game;
}

// proposals is the number of teams put to a vote; the leadership moves once for each.
function expectGame(room, game, { quests, score, proposals, ended }) {
  const count = room.roles.length;
  expect(game.stage).toBe("over");
  expect(game.results).toHaveLength(quests);
  const good = game.results.filter((result) => result.success).length;
  expect(`${good}-${game.results.length - good}`).toBe(score);
  expect(game.history.map((entry) => entry.leader))
    .toEqual(Array.from({ length: proposals }, (_, i) => ((room.firstLeader - 1 + i) % count) + 1));
  expect(game.ended).toEqual(ended);
  expect(game.roles).toEqual(room.roles);
}

describe.each([5, 10])("whole games over HTTP with %i players", (playerCount) => {
  it("good wins when the assassin misses", async () => {
    const room = await table(playerCount);
    expect((await reject(room)).rejects).toBe(1);
    for (const outcome of "sfss") await playQuest(room, outcome);
    const miss = room.seatOf("percival");
    const game = await assassinate(room, miss);
    expectGame(room, game, {
      quests: 4, score: "3-1", proposals: 5, ended: { winner: "good", reason: "assassination", target: miss },
    });
  });

  it("evil wins with three failed quests", async () => {
    const room = await table(playerCount);
    let game;
    for (const outcome of "fsff") game = await playQuest(room, outcome);
    expectGame(room, game, {
      quests: 4, score: "1-3", proposals: 4, ended: { winner: "evil", reason: "quests", target: null },
    });
  });

  it("evil wins with five rejections in a row", async () => {
    const room = await table(playerCount);
    await playQuest(room, "s");
    let game;
    for (let i = 1; i <= 5; i += 1) {
      game = await reject(room);
      expect(game.rejects).toBe(i);
    }
    expectGame(room, game, {
      quests: 1, score: "1-0", proposals: 6, ended: { winner: "evil", reason: "rejects", target: null },
    });
  });

  it("evil wins when Merlin is hit", async () => {
    const room = await table(playerCount);
    for (const outcome of "sss") await playQuest(room, outcome);
    const merlin = room.seatOf("merlin");
    const game = await assassinate(room, merlin);
    expectGame(room, game, {
      quests: 3, score: "3-0", proposals: 3, ended: { winner: "evil", reason: "assassination", target: merlin },
    });
  });
});

const ACTIONS = {
  team: { step: 1, seats: [1, 2] },
  vote: { step: 1, approve: true },
  quest: { step: 1, success: true },
  assassinate: { step: 1, seat: 1 },
  abort: { step: 1 },
  rematch: { step: 1 },
};

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

describe("refused actions", () => {
  it("checks the room, then the session, then the content, then the game", async () => {
    const room = await lobby(5);
    const { call, code, host } = room;
    const raw = (path, headers, body) => call(path, { method: "POST", headers, body });
    for (const [action, body] of Object.entries(ACTIONS)) {
      await expectError(await raw(`/api/rooms/ABCDEFGH/${action}`, {}, "{"), 404, "Room not found");
      await expectError(await raw(`/api/rooms/${code}/${action}`, {}, "{"), 401, "Invalid session");
      await expectError(await raw(`/api/rooms/${code}/${action}`, bearer(host), "{"), 400, "Invalid JSON");
      for (const bad of ["null", "[]", "1"]) {
        await expectError(await raw(`/api/rooms/${code}/${action}`, bearer(host), bad), 400, "Invalid request body");
      }
      await expectError(await send(call, code, host, action, body), 409, "No game in progress");
    }
  });

  it("answers 400 to fields of the wrong type, even without a game", async () => {
    const room = await lobby(5);
    const cases = [
      ["team", { seats: [1, 2] }, "step must be an integer"],
      ["team", { step: 1, seats: "12" }, "seats must be a list"],
      ["vote", { step: "1", approve: true }, "step must be an integer"],
      ["vote", { step: 1, approve: "yes" }, "approve must be a boolean"],
      ["quest", { step: 1, success: 1 }, "success must be a boolean"],
      ["assassinate", { step: 1, seat: "1" }, "seat must be an integer"],
    ];
    for (const [action, body, message] of cases) {
      await expectError(await send(room.call, room.code, room.host, action, body), 400, message);
    }
  });

  it("takes the acting seat from the session and answers with the rule's status", async () => {
    const room = await table(5);
    const { step, leader } = await current(room);
    const other = (leader % 5) + 1;
    const session = room.sessions[other - 1];
    await expectError(
      await send(room.call, room.code, session, "team", { step, seats: [1, 2], seat: leader }),
      403, "Only the leader picks the team",
    );
    await expectError(await send(room.call, room.code, session, "vote", { step, approve: true }), 409, "The game has moved on");
    await propose(room, [1, 2]);
    const { game } = await play(room, other, "vote", { step: step + 1, approve: false, seat: leader });
    expect(game.voted).toEqual([other]);
  });

  it("refuses a method other than POST and an oversized action", async () => {
    const room = await table(5);
    const response = await room.call(`/api/rooms/${room.code}/vote`, { headers: bearer(room.host) });
    await expectError(response, 405, "Method not allowed");
    const big = { step: 1, approve: true, note: "x".repeat(4096) };
    for (const action of Object.keys(ACTIONS)) {
      await expectError(await send(room.call, room.code, room.host, action, big), 413, "Request body too large");
    }
  });

  it("shows no game to someone who only has the room code", async () => {
    const call = client();
    const room = await lobby(5);
    const started = await readyAndStart(room);
    const state = await (await call(`/api/rooms/${room.code}`)).json();
    for (const body of [started, state]) expect(Object.keys(body).sort()).toEqual(["phase", "players", "roomCode", "rules", "table"]);
  });
});
