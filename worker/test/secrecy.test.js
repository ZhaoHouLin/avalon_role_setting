import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { bearer, current, play, propose, readMe, send, startedRoom, voteAll } from "./helpers.js";

// Everything a response may contain is written out here, so that nothing in the
// game code can change the expectation along with the response.
const ROLES = {
  merlin: { name: "梅林", allegiance: "good", description: "知道多數邪惡陣營玩家的位置；莫德雷德不在他的視野內。" },
  percival: { name: "派西維爾", allegiance: "good", description: "會看到梅林與莫甘娜的位置，但無法分辨誰是真正的梅林。" },
  loyal: { name: "亞瑟的忠臣", allegiance: "good", description: "沒有額外資訊，與正義陣營一起完成任務。" },
  mordred: { name: "莫德雷德", allegiance: "evil", description: "邪惡陣營成員；梅林看不到莫德雷德。" },
  morgana: { name: "莫甘娜", allegiance: "evil", description: "邪惡陣營成員；在派西維爾眼中會偽裝成梅林。" },
  assassin: { name: "刺客", allegiance: "evil", description: "邪惡陣營成員；若正義完成三次任務，最後可刺殺梅林。" },
  oberon: { name: "奧伯倫", allegiance: "evil", description: "邪惡陣營成員，但不會認識其他邪惡玩家，其他邪惡玩家也看不到他。" },
};

const VISIBLE_TO = {
  merlin: ["morgana", "assassin", "oberon"],
  percival: ["merlin", "morgana"],
  assassin: ["mordred", "morgana"],
  morgana: ["mordred", "assassin"],
  mordred: ["morgana", "assassin"],
  loyal: [],
  oberon: [],
};

const DEALT = {
  5: ["merlin", "percival", "loyal", "morgana", "assassin"],
  10: ["merlin", "percival", "loyal", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin", "oberon"],
};
const TEAM_SIZES = { 5: [2, 3, 2, 3, 3], 10: [3, 4, 4, 5, 5] };
const FAILS_NEEDED = { 5: [1, 1, 1, 1, 1], 10: [1, 1, 1, 2, 1] };

const seatsOf = (bySeat) => Object.keys(bySeat).map(Number).sort((a, b) => a - b);
const roomStub = (room) => env.ROOMS.get(env.ROOMS.idFromName(room.code));
const storageOf = (room) => runInDurableObject(roomStub(room), async (_, state) => Object.fromEntries(await state.storage.list()));

// A started game together with the test's own record of everything sent to it.
async function recordedGame(count) {
  const room = await startedRoom(count);
  const roles = [];
  for (const session of room.sessions) roles.push((await readMe(room, session)).role.id);
  expect([...roles].sort()).toEqual([...DEALT[count]].sort());

  const seats = roles.map((_, index) => index + 1);
  const firstLeader = (await current(room)).leader;
  const record = {
    ...room,
    roles,
    seats,
    evil: seats.filter((seat) => ROLES[roles[seat - 1]].allegiance === "evil"),
    good: seats.filter((seat) => ROLES[roles[seat - 1]].allegiance === "good"),
    seatOf: (id) => roles.indexOf(id) + 1,
    // The seat that leads after the leadership has moved on a number of times.
    leaderAfter: (moves) => ((firstLeader - 1 + moves) % count) + 1,
    votes: {},
    cards: {},
    shared: {
      step: 1, stage: "team", quest: 1, leader: firstLeader, rejects: 0, teamSize: TEAM_SIZES[count][0],
      failsNeeded: 1, team: null, history: [], results: [], ended: null,
    },
  };

  const publicData = () => ({
    roomCode: room.code,
    phase: "playing",
    players: room.sessions.map((session, index) => ({
      id: session.playerId, name: index ? `Player ${index + 1}` : "Host", ready: true, isHost: index === 0,
    })),
  });

  record.expected = (seat) => {
    const id = roles[seat - 1];
    const known = seats.filter((other) => VISIBLE_TO[id].includes(roles[other - 1]));
    return {
      ...publicData(),
      playerId: room.sessions[seat - 1].playerId,
      role: { id, ...ROLES[id], seat, hint: known.length ? `你知道的座位：${known.join("、")}` : "" },
      game: {
        ...record.shared,
        voted: seatsOf(record.votes),
        played: seatsOf(record.cards),
        myVote: record.votes[seat] ?? null,
        myCard: record.cards[seat] ?? null,
        canAssassinate: record.shared.stage === "assassin" && id === "assassin",
        roles: record.shared.ended ? roles : null,
      },
    };
  };

  record.checkEveryone = async () => {
    for (const seat of seats) expect(await readMe(room, room.sessions[seat - 1])).toEqual(record.expected(seat));
    expect(await (await room.call(`/api/rooms/${room.code}`)).json()).toEqual(publicData());
  };

  // Call after recording the effect: the response must already match it.
  record.send = async (seat, action, fields) => {
    const step = action.step;
    const body = await play(room, seat, action.name, { step, ...fields });
    expect(body).toEqual(record.expected(seat));
  };

  record.propose = async (team) => {
    const { step, leader } = record.shared;
    Object.assign(record.shared, { step: step + 1, stage: "vote", team: [...team].sort((a, b) => a - b) });
    await record.send(leader, { name: "team", step }, { seats: team });
  };

  // Records a vote; the last one also applies the outcome the caller states.
  record.vote = async (seat, approve, outcome) => {
    const { step } = record.shared;
    record.votes[seat] = approve;
    if (outcome) {
      const { quest, leader, team, history } = record.shared;
      const entry = { quest, leader, team, votes: record.votes, approved: outcome.stage === "quest" };
      record.votes = {};
      Object.assign(record.shared, { step: step + 1, history: [...history, entry], ...outcome });
    }
    await record.send(seat, { name: "vote", step }, { approve });
  };

  record.card = async (seat, success, outcome) => {
    const { step } = record.shared;
    record.cards[seat] = success;
    if (outcome) {
      record.cards = {};
      Object.assign(record.shared, { step: step + 1, team: null, ...outcome });
    }
    await record.send(seat, { name: "quest", step }, { success });
  };

  return record;
}

describe.each([5, 10])("what each of %i players sees", (count) => {
  it("is exactly their own view at every moment of a game", async () => {
    const game = await recordedGame(count);
    const { seats, leaderAfter } = game;
    const half = Math.floor(count / 2);
    const everyone = [...game.evil, ...game.good];
    const teamOf = (quest) => everyone.slice(0, TEAM_SIZES[count][quest - 1]);
    await game.checkEveryone();

    // Votes on the current team, checking everyone halfway and once it settles.
    const poll = async (approveFrom, outcome) => {
      for (const seat of seats) {
        await game.vote(seat, approveFrom(seat), seat === count ? outcome : undefined);
        if (seat === half || seat === count) await game.checkEveryone();
      }
    };

    await game.propose(teamOf(1));
    await game.checkEveryone();
    await poll((seat) => seat <= half, { stage: "team", team: null, rejects: 1, leader: leaderAfter(1) });

    const results = [];
    // Plays the team's cards; the first evil member fails if the quest is to fail.
    const quest = async (number, fails, next) => {
      const team = teamOf(number);
      await game.propose(team);
      await poll((seat) => seat !== 1, { stage: "quest", rejects: 0 });
      results.push({
        quest: number, team: [...team].sort((a, b) => a - b), successes: team.length - fails, fails, success: !fails,
      });
      for (const [index, seat] of team.entries()) {
        const last = index === team.length - 1;
        await game.card(seat, index >= fails, last ? { results: [...results], ...next } : undefined);
        if (index === 0 || last) await game.checkEveryone();
      }
    };
    const nextQuest = (number, moves) => ({
      stage: "team", quest: number, leader: leaderAfter(moves), teamSize: TEAM_SIZES[count][number - 1],
      failsNeeded: FAILS_NEEDED[count][number - 1],
    });

    await quest(1, 1, nextQuest(2, 2));
    await quest(2, 0, nextQuest(3, 3));
    await quest(3, 0, nextQuest(4, 4));
    await quest(4, 0, { stage: "assassin", leader: leaderAfter(5) });

    const { step } = game.shared;
    const target = game.seatOf("percival");
    Object.assign(game.shared, {
      step: step + 1, stage: "over", ended: { winner: "good", reason: "assassination", target },
    });
    await game.send(game.seatOf("assassin"), { name: "assassinate", step }, { seat: target });
    await game.checkEveryone();
  }, 30_000);
});

describe("quest cards", () => {
  it("leave no trace of a good player's refused fail", async () => {
    const game = await recordedGame(5);
    const [evil] = game.evil;
    const [good] = game.good;
    await propose(game, [evil, good]);
    await voteAll(game, 5);
    const { step } = await current(game);

    const views = async () => {
      const all = [];
      for (const session of game.sessions) all.push(await readMe(game, session));
      return all;
    };
    const before = { views: await views(), storage: await storageOf(game) };
    const refused = await send(game.call, game.code, game.sessions[good - 1], "quest", { step, success: false });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "Good players cannot fail a quest" });
    expect(await views()).toEqual(before.views);
    expect(await storageOf(game)).toEqual(before.storage);

    const { game: after } = await play(game, good, "quest", { step, success: true });
    expect(after.played).toEqual([good]);
  });

  // Overwrites the random deal so that two rooms can be compared.
  async function rig(room, roles) {
    await runInDurableObject(roomStub(room), async (_, state) => {
      const stored = await state.storage.get("room");
      stored.players.forEach((player, index) => { player.role = { id: roles[index], seat: index + 1 }; });
      stored.game.roles = roles;
      stored.game.leader = 1;
      await state.storage.put("room", stored);
    });
  }

  it("are not stored against the player who played them", async () => {
    // Seats 1 and 3 are both evil, so either of them may be the one who fails.
    const roles = ["morgana", "merlin", "assassin", "percival", "loyal"];
    const dumps = [];
    for (const failer of [1, 3]) {
      const room = await startedRoom(5);
      await rig(room, roles);
      await propose(room, [1, 3]);
      await voteAll(room, 5);
      const { step } = await current(room);
      for (const seat of [1, 3]) await play(room, seat, "quest", { step, success: seat !== failer });
      dumps.push(await storageOf(room));
    }

    for (const dump of dumps) {
      expect(Object.keys(dump)).toEqual(["room"]);
      expect(dump.room.game.cards).toEqual({});
      expect(dump.room.game.results).toEqual([{ quest: 1, team: [1, 3], successes: 1, fails: 1, success: false }]);
      for (const player of dump.room.players) {
        expect(Object.keys(player).sort()).toEqual(["id", "isHost", "name", "ready", "role", "token"]);
      }
    }
    const [first, second] = dumps.map((dump) => {
      const { roles: dealt, ...rest } = dump.room.game;
      expect(dealt).toEqual(roles);
      return JSON.stringify(rest);
    });
    expect(first).toBe(second);
    const [one, two] = dumps.map(({ room }) => ({
      keys: Object.keys(room).sort(),
      players: room.players.map(({ id, token, ...rest }) => rest),
    }));
    expect(one).toEqual(two);
  });
});

describe("sessions", () => {
  it("answers 401 to every action without a token from this room", async () => {
    const room = await startedRoom(5);
    const other = await startedRoom(5);
    const before = await storageOf(room);
    const actions = {
      team: { step: 1, seats: [1, 2] },
      vote: { step: 1, approve: true },
      quest: { step: 1, success: true },
      assassinate: { step: 1, seat: 1 },
      abort: { step: 1 },
      rematch: { step: 1 },
    };
    for (const [action, body] of Object.entries(actions)) {
      for (const headers of [{}, bearer({ token: "0".repeat(64) }), ...other.sessions.map(bearer)]) {
        const response = await room.call(`/api/rooms/${room.code}/${action}`, {
          method: "POST", headers, body: JSON.stringify(body),
        });
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: "Invalid session" });
      }
    }
    expect(await storageOf(room)).toEqual(before);
  });
});
