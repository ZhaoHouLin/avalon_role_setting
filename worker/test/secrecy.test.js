import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { botMove } from "../../app/test-table/bot.js";
import { bearer, current, play, propose, readMe, send, startedRoom, voteAll } from "./helpers.js";
import { edit, enter, enterAll, ring, stored } from "./socket.js";
import { attempt, canAssassinate, table, toAssassination, vanish } from "./table.js";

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
// The roles in the game in the order of the role list, which tells nothing of the seats.
const SETUP = {
  5: ["merlin", "percival", "loyal", "morgana", "assassin"],
  10: ["merlin", "percival", "loyal", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin", "oberon"],
};
// The 10 player rooms of these tests turn the Lady of the Lake off.
const RULES = {
  5: { roles: ["percival", "morgana"], lady: false, lancelot: 1, custom: { roles: false, lady: false } },
  10: { roles: ["percival", "morgana", "mordred", "oberon"], lady: false, lancelot: 1, custom: { roles: false, lady: true } },
};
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
      setup: { roles: SETUP[count], lady: false, lancelot: null }, lady: null, lancelot: null,
    },
  };

  const publicData = () => ({
    roomCode: room.code,
    phase: "playing",
    table: "round",
    players: room.sessions.map((session, index) => ({
      id: session.playerId, name: index ? `Player ${index + 1}` : "Host", ready: true, isHost: index === 0,
    })),
    rules: RULES[count],
  });

  record.expected = (seat) => {
    const id = roles[seat - 1];
    const known = seats.filter((other) => VISIBLE_TO[id].includes(roles[other - 1]));
    return {
      ...publicData(),
      playerId: room.sessions[seat - 1].playerId,
      role: { id, ...ROLES[id], seat, knows: known },
      game: {
        ...record.shared,
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        voted: seatsOf(record.votes),
        played: seatsOf(record.cards),
        myVote: record.votes[seat] ?? null,
        myCard: record.cards[seat] ?? null,
        canAssassinate: record.shared.stage === "assassin" && id === "assassin",
        roles: record.shared.ended ? roles : null,
        side: ROLES[id].allegiance,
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

describe.each([5, 10])("what each of %i connected players is sent", (count) => {
  it("is their own view and nothing more at every change of a game", async () => {
    const game = await recordedGame(count);
    const { seats, leaderAfter } = game;
    const connections = await enterAll(game);
    // Each connection also heard of everybody who connected after it.
    const latest = [];
    for (const [index, connection] of connections.entries()) {
      latest[index] = connection.first;
      for (let later = index + 1; later < count; later += 1) latest[index] = await connection.next();
    }

    let { step } = game.shared;
    let { stepAt } = await stored(game);
    const live = () => ({
      presence: Array(count).fill("online"),
      skip: game.shared.stage === "over" ? null : { host: stepAt + 180_000, anyone: stepAt + 360_000 },
      notices: [],
      claims: [],
    });
    const check = (message, seat) => expect(message)
      .toEqual({ type: "state", now: expect.any(Number), state: game.expected(seat), live: live() });
    for (const seat of seats) check(latest[seat - 1], seat);

    const send = game.send;
    game.send = async (...args) => {
      const before = Date.now();
      await send(...args);
      const value = await stored(game);
      // The clock for skipping starts over with a new step and only then.
      if (game.shared.step === step) {
        expect(value.stepAt).toBe(stepAt);
      } else {
        expect(value.stepAt).toBeGreaterThanOrEqual(before);
        expect(value.stepAt).toBeLessThanOrEqual(Date.now());
      }
      ({ step } = game.shared);
      ({ stepAt } = value);
      for (const seat of seats) check(await connections[seat - 1].next(), seat);
    };

    const everyone = [...game.evil, ...game.good];
    const teamOf = (quest) => everyone.slice(0, TEAM_SIZES[count][quest - 1]);
    const poll = async (approveFrom, outcome) => {
      for (const seat of seats) await game.vote(seat, approveFrom(seat), seat === count ? outcome : undefined);
    };
    await game.propose(teamOf(1));
    await poll((seat) => seat <= count / 2, { stage: "team", team: null, rejects: 1, leader: leaderAfter(1) });

    const results = [];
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

    const last = game.shared.step;
    const target = game.seatOf("percival");
    Object.assign(game.shared, {
      step: last + 1, stage: "over", ended: { winner: "good", reason: "assassination", target },
    });
    await game.send(game.seatOf("assassin"), { name: "assassinate", step: last }, { seat: target });
  }, 30_000);
});

// Two rooms see the same events; only who holds the assassination differs.
describe("the assassination changing hands", () => {
  // Seat 3 is the assassin in one deal and loyal in the other.
  const DEALS = [
    ["merlin", "percival", "assassin", "morgana", "loyal"],
    ["merlin", "percival", "loyal", "morgana", "assassin"],
  ];
  const BYSTANDERS = [1, 2];

  // Everything a seat was sent, without what names the room or its own role.
  // Skip times become their order of appearance, so that a restart still shows.
  function comparable(inbox) {
    const times = [];
    return inbox.filter((message) => message !== "pong").map(({ type, state, live }) => {
      const { roomCode, playerId, role, players, ...shared } = state;
      let skip = null;
      if (live.skip) {
        expect(live.skip.anyone - live.skip.host).toBe(180_000);
        if (!times.includes(live.skip.host)) times.push(live.skip.host);
        skip = times.indexOf(live.skip.host);
      }
      return {
        type,
        // Each room has its own game id; it says nothing about the game.
        state: { ...shared, game: shared.game && { ...shared.game, id: typeof shared.game.id }, players: players.map(({ id, ...player }) => player) },
        live: { presence: live.presence, skip, notices: live.notices.map(({ at, ...notice }) => notice) },
      };
    });
  }

  async function watched(events) {
    const rooms = [];
    for (const roles of DEALS) {
      const room = await table(roles);
      await toAssassination(room);
      await events(room);
      const seen = [];
      for (const seat of BYSTANDERS) {
        const connection = room.connections[seat - 1];
        // The answer to a ping follows everything sent before it.
        connection.send("ping");
        await connection.until((message) => message === "pong");
        seen.push(comparable(connection.inbox));
      }
      rooms.push({ room, seen });
    }
    return rooms;
  }

  it("is not told to the others when an offline assassin is replaced", async () => {
    const [replaced, unchanged] = await watched(async (room) => {
      await vanish(room, 3);
      await ring(room);
      expect((await attempt(room, 2, "skip")).status).toBe(409);
      await enter(room, room.sessions[1]);
    });
    expect(await canAssassinate(replaced.room)).toEqual([4]);
    expect(await canAssassinate(unchanged.room)).toEqual([5]);
    expect(replaced.seen).toEqual(unchanged.seen);
    expect(replaced.seen[0].at(-1).live.presence).toEqual(["online", "online", "offline", "online", "online"]);
  });

  it("looks the same to the others whoever is skipped", async () => {
    const [first, second] = await watched(async (room) => {
      await edit(room, (value) => { value.stepAt -= 180_000; });
      expect((await attempt(room, 1, "skip")).status).toBe(200);
    });
    expect(await canAssassinate(first.room)).toEqual([4]);
    expect(await canAssassinate(second.room)).toEqual([4]);
    expect(first.seen).toEqual(second.seen);
    expect(first.seen[0].at(-1).live.notices).toEqual([{ type: "skipped", name: "Host", stage: "assassin" }]);
  });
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
        // A player who joined also has `source`: a short hash of where they joined from, nothing about the game.
        expect(Object.keys(player).filter((key) => key !== "source").sort()).toEqual(["id", "isHost", "name", "ready", "role", "token"]);
        if (player.source !== undefined) expect(player.source).toMatch(/^[0-9a-f]{16}$/);
      }
    }
    const [first, second] = dumps.map((dump) => {
      const { roles: dealt, id, ...rest } = dump.room.game;
      expect(dealt).toEqual(roles);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      return JSON.stringify(rest);
    });
    expect(first).toBe(second);
    const [one, two] = dumps.map(({ room }) => ({
      keys: Object.keys(room).sort(),
      // id, token and where each joined from differ between the two rooms by chance.
      players: room.players.map(({ id, token, source, ...rest }) => rest),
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

// Card 498: the new roles and rules, a whole game each, checked on every phone after every move.
// The part of a view that is the same for everybody must be the same on every phone; what is
// left over is checked seat by seat against the stored game, with the rules written out here.
describe("each phone's view with the new roles and rules", () => {
  const EVIL_AT_START = ["assassin", "morgana", "mordred", "oberon", "minion", "lancelot-evil"];
  const EYES_OPEN = ["assassin", "morgana", "mordred", "minion"];
  const NAMES = {
    merlin: "梅林", percival: "派西維爾", loyal: "亞瑟的忠臣", mordred: "莫德雷德", morgana: "莫甘娜", assassin: "刺客",
    oberon: "奧伯倫", minion: "莫德雷德的爪牙", "lancelot-good": "正義的藍斯洛特", "lancelot-evil": "邪惡的藍斯洛特",
  };
  const startSide = (id) => (EVIL_AT_START.includes(id) ? "evil" : "good");
  function knowsOf(roles, seat, variant) {
    const id = roles[seat - 1];
    const seats = roles.map((_, index) => index + 1);
    const holding = (...ids) => seats.filter((other) => ids.includes(roles[other - 1]));
    if (id === "merlin") return seats.filter((other) => startSide(roles[other - 1]) === "evil" && roles[other - 1] !== "mordred");
    if (id === "percival") return holding("merlin", "morgana");
    if (EYES_OPEN.includes(id)) return seats.filter((other) => other !== seat && startSide(roles[other - 1]) === "evil" && roles[other - 1] !== "oberon");
    if (variant === 3 && id === "lancelot-good") return holding("lancelot-evil");
    if (variant === 3 && id === "lancelot-evil") return holding("lancelot-good");
    return [];
  }

  // Takes what may differ from phone to phone out of a view, leaving what all of them share.
  function shared(view) {
    const { playerId, role, game, ...rest } = view;
    const { myVote, myCard, canAssassinate, side, lady, ...open } = game;
    const checks = lady ? lady.checks.map(({ side: seen, ...check }) => check) : null;
    return { ...rest, game: { ...open, lady: lady ? { ...lady, checks } : null } };
  }

  async function checkEveryone(room, variant) {
    const { game } = await stored(room);
    const views = [];
    for (const session of room.sessions) views.push(await readMe(room, session));
    const common = shared(views[0]);
    for (const [index, view] of views.entries()) {
      const seat = index + 1;
      const id = game.roles[seat - 1];
      expect(shared(view), `seat ${seat}: the shared part`).toEqual(common);
      expect(view.playerId).toBe(room.sessions[index].playerId);
      expect({ ...view.role, description: undefined }).toEqual({
        id, name: NAMES[id], allegiance: startSide(id), description: undefined, seat, knows: knowsOf(game.roles, seat, variant),
      });
      const now = id.startsWith("lancelot-") && game.lancelot?.switched ? (startSide(id) === "good" ? "evil" : "good") : startSide(id);
      expect(view.game.side, `seat ${seat}: side`).toBe(now);
      expect(view.game.myVote).toBe(game.votes[seat] ?? null);
      expect(view.game.myCard).toBe(game.cards[seat] ?? null);
      expect(view.game.canAssassinate).toBe(game.assassin === seat);
      if (game.lady) {
        view.game.lady.checks.forEach((check, i) => {
          const truth = game.lady.checks[i];
          if (truth.holder === seat && truth.target) expect(check.side).toBe(truth.side);
          else expect(check, `seat ${seat} must not see what seat ${truth.holder} saw`).not.toHaveProperty("side");
        });
      }
    }
    // Nothing secret in what everybody shares.
    expect(common.game.roles).toEqual(game.ended ? game.roles : null);
    if (common.game.lancelot) {
      expect(common.game.lancelot).not.toHaveProperty("deck");
      expect(common.game.lancelot.flips).toEqual(game.lancelot.flips);
      expect(common.game.lancelot.switched).toBe(game.lancelot.switched);
      if (variant === 2) expect(common.game.lancelot.plan).toEqual(game.lancelot.plan);
      else expect(common.game.lancelot).not.toHaveProperty("plan");
    }
    for (const field of ["votes", "cards", "assassin"]) expect(common.game).not.toHaveProperty(field);
    return views;
  }

  it.each([
    ["two minions and the Lady", 8, { roles: [], lady: true, lancelot: 1 }, null],
    ["Lancelot game 1 with the Lady, switched twice", 7, { roles: ["percival", "lancelot"], lady: true, lancelot: 1 }, [true, false, true, false, false]],
    // The switch is planned before quest 3: every game plays at least three quests, so it always
    // happens, whichever way the dealt roles make the quests go.
    ["Lancelot game 2 with the Lady, switched once", 7, { roles: ["percival", "lancelot"], lady: true, lancelot: 2 }, [true, false, false]],
    ["Lancelot game 3 with two minions and the Lady", 10, { roles: ["lancelot"], lady: true, lancelot: 3 }, null],
  ])("is only that phone's own with %s", async (_, count, rules, cards) => {
    const room = await startedRoom(count, rules);
    // The loyalty cards are shuffled; set here so that the game is sure to switch.
    if (cards) await edit(room, (value) => { if (rules.lancelot === 1) value.game.lancelot.deck = cards; else value.game.lancelot.plan = cards; });
    const random = (() => { let state = count * 97 + rules.lancelot; return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; }; })();
    let checked = 0;
    for (let round = 0; round < 300; round += 1) {
      const views = await checkEveryone(room, rules.lancelot);
      checked += 1;
      if (views[0].game.stage === "over") break;
      for (const [index, view] of views.entries()) {
        const move = botMove(view, null, random);
        if (!move) continue;
        expect((await send(room.call, room.code, room.sessions[index], move.type, move.body)).status).toBe(200);
      }
    }
    const { game } = await stored(room);
    expect(game.stage).toBe("over");
    expect(game.lady.checks.some((check) => check.target)).toBe(true);
    expect(game.roles.filter((id) => id === "minion").length).toBe({ 8: 2, 7: 1, 10: 2 }[count]);
    if (cards) expect(game.lancelot.flips.some((flip) => flip.change)).toBe(true);
    expect(checked).toBeGreaterThan(10);
  }, 30000);
});
