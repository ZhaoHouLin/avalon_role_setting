import { describe, expect, it } from "vitest";
import { applyAction, newGame, RuleError, tallyVotes } from "../src/game.js";

// Expected values are deliberately written out here instead of being taken from
// the game code, so that a wrong rule in the code cannot also change the expectation.
const ROLES = {
  5: ["merlin", "percival", "loyal", "morgana", "assassin"],
  6: ["merlin", "percival", "loyal", "loyal", "morgana", "assassin"],
  7: ["merlin", "percival", "loyal", "loyal", "morgana", "assassin", "oberon"],
  8: ["merlin", "percival", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin"],
  9: ["merlin", "percival", "loyal", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin"],
  10: ["merlin", "percival", "loyal", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin", "oberon"],
};

const TEAM_SIZES = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 4, 5, 5],
};

const seatsUpTo = (count) => Array.from({ length: count }, (_, index) => index + 1);

function deepFreeze(value) {
  if (value && typeof value === "object") Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

// Freezing the input makes any mutation of the previous state throw.
const act = (game, type, seat, fields = {}) => applyAction(deepFreeze(game), { type, seat, step: game.step, ...fields });

const propose = (game, seats) => act(game, "team", game.leader, { seats });

// The first `yes` seats approve, the others reject.
function voteAll(game, yes) {
  return seatsUpTo(game.roles.length).reduce((state, seat) => act(state, "vote", seat, { approve: seat <= yes }), game);
}

function expectRule(game, action, status) {
  const before = structuredClone(game);
  let thrown;
  try { applyAction(game, action); } catch (cause) { thrown = cause; }
  expect(thrown).toBeInstanceOf(RuleError);
  expect(thrown.status).toBe(status);
  expect(game).toStrictEqual(before);
}

describe("new game", () => {
  it("starts in the team stage", () => {
    expect(newGame(ROLES[5], 3)).toStrictEqual({
      step: 1,
      stage: "team",
      roles: ["merlin", "percival", "loyal", "morgana", "assassin"],
      quest: 1,
      leader: 3,
      rejects: 0,
      team: null,
      votes: {},
      cards: {},
      history: [],
      results: [],
      assassin: null,
      ended: null,
    });
  });

  it("starts from the given step", () => {
    expect(newGame(ROLES[5], 1, 7).step).toBe(7);
  });

  it("refuses an unsupported player count or leader seat", () => {
    for (const args of [[["merlin", "assassin"], 1], [null, 1], [ROLES[5], 0], [ROLES[5], 6], [ROLES[5], "1"]]) {
      expect(() => newGame(...args)).toThrow(RuleError);
    }
  });
});

describe("team", () => {
  const cells = Object.entries(TEAM_SIZES).flatMap(([players, sizes]) => sizes.map((size, index) => [Number(players), index + 1, size]));

  it.each(cells)("%i players, quest %i takes %i", (players, quest, size) => {
    const game = { ...newGame(ROLES[players], 1), quest };
    expect(propose(game, seatsUpTo(size)).stage).toBe("vote");
    for (const wrong of [size - 1, size + 1]) {
      expectRule(game, { type: "team", seat: 1, step: 1, seats: seatsUpTo(wrong) }, 400);
    }
  });

  it("sorts the seats and moves to the vote", () => {
    const next = propose(newGame(ROLES[5], 2), [4, 2]);
    expect(next).toMatchObject({ stage: "vote", step: 2, team: [2, 4], leader: 2, votes: {} });
  });

  it("refuses bad seat lists", () => {
    const game = newGame(ROLES[5], 1);
    const lists = [undefined, null, "12", { 0: 1, 1: 2, length: 2 }, [1], [1, 2, 3], [1, 1], [0, 1], [1, 6], [1, 2.5], [1, "2"], [1, null], [, 1]];
    for (const seats of lists) expectRule(game, { type: "team", seat: 1, step: 1, seats }, 400);
  });
});

describe("vote", () => {
  const voting = (players = 5, leader = 1) => propose(newGame(ROLES[players], leader), seatsUpTo(TEAM_SIZES[players][0]));

  it("keeps the step until everyone has voted", () => {
    const next = act(voting(), "vote", 1, { approve: true });
    expect(next).toMatchObject({ stage: "vote", step: 2, votes: { 1: true }, history: [] });
  });

  it("passes on a majority, records it and clears the votes", () => {
    expect(voteAll(voting(), 3)).toMatchObject({
      stage: "quest",
      step: 3,
      leader: 1,
      team: [1, 2],
      votes: {},
      rejects: 0,
      history: [{ quest: 1, leader: 1, team: [1, 2], votes: { 1: true, 2: true, 3: true, 4: false, 5: false }, approved: true }],
    });
  });

  it.each([[6, 3], [8, 4], [10, 5]])("rejects an even split with %i players", (players, yes) => {
    const next = voteAll(voting(players), yes);
    expect(next).toMatchObject({ stage: "team", step: 3, leader: 2, team: null, votes: {}, rejects: 1, quest: 1 });
    expect(next.history[0].approved).toBe(false);
  });

  it("counts only the votes actually cast", () => {
    expect(tallyVotes({})).toBe(false);
    expect(tallyVotes({ 1: true })).toBe(true);
    expect(tallyVotes({ 1: true, 4: false })).toBe(false);
    expect(tallyVotes({ 1: true, 2: true, 5: false })).toBe(true);
    expect(tallyVotes({ 1: true, 2: false, 5: false })).toBe(false);
  });

  it("passes the leadership from the last seat back to seat 1", () => {
    expect(voteAll(voting(5, 5), 0).leader).toBe(1);
  });

  const rejected = (times) => {
    let game = newGame(ROLES[5], 1);
    for (let i = 0; i < times; i += 1) game = voteAll(propose(game, [1, 2]), 0);
    return game;
  };

  it("gives evil the game on the fifth rejection in a row", () => {
    const game = rejected(5);
    expect(game).toMatchObject({
      stage: "over",
      step: 11,
      rejects: 5,
      team: null,
      votes: {},
      assassin: null,
      ended: { winner: "evil", reason: "rejects", target: null },
    });
    expect(game.history).toHaveLength(5);
  });

  it("resets the count when a team passes after four rejections", () => {
    const game = rejected(4);
    expect(game).toMatchObject({ stage: "team", rejects: 4, leader: 5, ended: null });
    expect(voteAll(propose(game, [1, 2]), 5)).toMatchObject({ stage: "quest", rejects: 0, ended: null });
  });
});

// Seats of the evil players, the assassin and Merlin in the role lists above.
const EVIL = {
  5: [4, 5],
  6: [5, 6],
  7: [5, 6, 7],
  8: [6, 7, 8],
  9: [7, 8, 9],
  10: [7, 8, 9, 10],
};
const ASSASSIN = { 5: 5, 6: 6, 7: 6, 8: 8, 9: 9, 10: 9 };

// A team of the right size made of evil players first, so that any of them can fail.
function teamFor(game) {
  const players = game.roles.length;
  const good = seatsUpTo(players).filter((seat) => !EVIL[players].includes(seat));
  return [...EVIL[players], ...good].slice(0, TEAM_SIZES[players][game.quest - 1]);
}

const toQuest = (game) => voteAll(propose(game, teamFor(game)), game.roles.length);

// Plays one quest in which `fails` evil team members fail it.
function playQuest(game, fails) {
  const questing = toQuest(game);
  let left = fails;
  const state = teamFor(game).reduce((current, seat) => {
    const fail = left > 0 && EVIL[game.roles.length].includes(seat);
    if (fail) left -= 1;
    return act(current, "quest", seat, { success: !fail });
  }, questing);
  expect(left).toBe(0);
  return state;
}

// Plays quests from the start; each letter is a success (s) or a failure (f).
function playQuests(players, outcomes) {
  return [...outcomes].reduce((game, outcome) => {
    const needed = players >= 7 && game.quest === 4 ? 2 : 1;
    return playQuest(game, outcome === "f" ? needed : 0);
  }, newGame(ROLES[players], 1));
}

describe("quest", () => {
  // [players, quest, succeeds with one fail, succeeds with two fails]
  const cells = [5, 6, 7, 8, 9, 10].flatMap((players) => [1, 2, 3, 4, 5].map(
    (quest) => [players, quest, players >= 7 && quest === 4, false],
  ));

  it.each(cells)("%i players, quest %i: success with one fail %s, with two %s", (players, quest, withOne, withTwo) => {
    for (const [fails, success] of [[1, withOne], [2, withTwo]]) {
      const game = playQuest({ ...newGame(ROLES[players], 1), quest }, fails);
      expect(game.results).toStrictEqual([
        { quest, team: expect.any(Array), successes: TEAM_SIZES[players][quest - 1] - fails, fails, success },
      ]);
    }
  });

  it("waits for the whole team before settling", () => {
    const game = act(toQuest(newGame(ROLES[5], 1)), "quest", 4, { success: false });
    expect(game).toMatchObject({ stage: "quest", step: 3, cards: { 4: false }, results: [] });
  });

  it("keeps only the counts and passes the leadership on", () => {
    const game = playQuest(newGame(ROLES[5], 1), 1);
    expect(game).toMatchObject({ stage: "team", step: 4, quest: 2, leader: 2, rejects: 0, team: null, votes: {} });
    expect(game.cards).toStrictEqual({});
    expect(game.results).toStrictEqual([{ quest: 1, team: [4, 5], successes: 1, fails: 1, success: false }]);
  });

  it("passes the leadership from the last seat back to seat 1", () => {
    expect(playQuest(newGame(ROLES[5], 5), 0).leader).toBe(1);
  });

  it("gives evil the game on the third failed quest", () => {
    const game = playQuests(5, "fsff");
    expect(game).toMatchObject({
      stage: "over",
      quest: 4,
      leader: 5,
      team: null,
      assassin: null,
      ended: { winner: "evil", reason: "quests", target: null },
    });
    expect(game.cards).toStrictEqual({});
  });

  it("moves to the assassination on the third successful quest", () => {
    const game = playQuests(5, "sffss");
    expect(game).toMatchObject({ stage: "assassin", quest: 5, leader: 1, team: null, assassin: 5, ended: null });
  });
});

describe("assassination", () => {
  const stabbing = (players) => playQuests(players, "sss");
  const stab = (game, target) => act(game, "assassinate", ASSASSIN[game.roles.length], { target });

  it("gives evil the game when Merlin is hit", () => {
    const game = stabbing(5);
    expect(stab(game, 1)).toMatchObject({
      stage: "over",
      step: game.step + 1,
      assassin: null,
      ended: { winner: "evil", reason: "assassination", target: 1 },
    });
  });

  it("gives good the game when Merlin is missed", () => {
    expect(stab(stabbing(5), 2).ended).toStrictEqual({ winner: "good", reason: "assassination", target: 2 });
  });

  it("accepts Oberon as an ordinary miss", () => {
    expect(stab(stabbing(7), 7).ended).toStrictEqual({ winner: "good", reason: "assassination", target: 7 });
    expect(stab(stabbing(10), 10).ended).toStrictEqual({ winner: "good", reason: "assassination", target: 10 });
  });

  it("refuses the assassin, known teammates and seats that do not exist", () => {
    // In a 10 player game seat 7 is Mordred, seat 8 Morgana and seat 9 the assassin.
    const game = stabbing(10);
    for (const target of [9, 7, 8, 0, 11, 1.5, "1", null, undefined, [1]]) {
      expectRule(game, { type: "assassinate", seat: 9, step: game.step, target }, 400);
    }
  });

  it("refuses everyone but the assassin, and a wrong step or stage", () => {
    const game = stabbing(5);
    for (const seat of [1, 4, 0, "5", undefined]) expectRule(game, { type: "assassinate", seat, step: game.step, target: 1 }, 403);
    expectRule(game, { type: "assassinate", seat: 5, step: game.step - 1, target: 1 }, 409);
    expectRule(game, { type: "team", seat: game.leader, step: game.step, seats: [1, 2] }, 409);
    expectRule(newGame(ROLES[5], 1), { type: "assassinate", seat: 5, step: 1, target: 1 }, 409);
  });

  it("refuses every action once the game is over", () => {
    const game = stab(stabbing(5), 1);
    const actions = [
      { type: "team", seat: game.leader, seats: [1, 2] },
      { type: "vote", seat: 1, approve: true },
      { type: "quest", seat: 1, success: true },
      { type: "assassinate", seat: 5, target: 1 },
    ];
    for (const action of actions) expectRule(game, { ...action, step: game.step }, 409);
  });
});

describe("quest refusals", () => {
  // Seats 4 (Morgana) and 5 (assassin) are evil; the team is [1, 4].
  const questing = () => voteAll(propose(newGame(ROLES[5], 1), [1, 4]), 5);
  const card = (seat, success, step = 3) => ({ type: "quest", seat, step, success });

  it("answers 409 to the wrong step or stage", () => {
    expectRule(questing(), card(1, true, 2), 409);
    expectRule(newGame(ROLES[5], 1), card(1, true, 1), 409);
    expectRule(questing(), { type: "vote", seat: 1, step: 3, approve: true }, 409);
  });

  it("answers 403 to a player who is not on the team", () => {
    for (const seat of [2, 5, 0, "1", undefined]) expectRule(questing(), card(seat, true), 403);
  });

  it("answers 400 to a card that is not a boolean and 403 to a fail from a good player", () => {
    for (const success of [undefined, null, 0, 1, "false"]) expectRule(questing(), card(4, success), 400);
    expectRule(questing(), card(1, false), 403);
  });

  it("answers 409 to a second card", () => {
    const game = act(questing(), "quest", 4, { success: true });
    for (const success of [true, false]) expectRule(game, card(4, success), 409);
  });
});

// mulberry32: a fixed seed replays the same games.
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("random games", () => {
  const GAMES = 200;
  const MAX_ACTIONS = 500;

  it("always finishes, whatever is thrown at it", () => {
    const random = seeded(20261216);
    const below = (max) => Math.floor(random() * max);
    const pick = (list) => list[below(list.length)];
    const shuffled = (list) => list.map((value) => [random(), value]).sort((a, b) => a[0] - b[0]).map(([, value]) => value);
    const reasons = new Set();
    const stabs = new Set();
    let refused = 0;
    let finished = 0;

    // Plain comparisons, because a matcher per refusal is too slow for this many.
    function mustRefuse(game, attempts) {
      const before = JSON.stringify(game);
      for (const [action, status] of attempts) {
        let thrown;
        try { applyAction(game, action); } catch (cause) { thrown = cause; }
        if (!(thrown instanceof RuleError) || thrown.status !== status) {
          throw new Error(`Expected ${status} for ${JSON.stringify(action)} in ${before}, got ${thrown}`);
        }
        refused += 1;
      }
      check(JSON.stringify(game) === before, "state changed by a refused action", game);
    }

    function check(condition, label, state) {
      if (!condition) throw new Error(`${label}: ${JSON.stringify(state)}`);
    }
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    for (const players of [5, 6, 7, 8, 9, 10]) {
      const seats = seatsUpTo(players);
      const good = seats.filter((seat) => !EVIL[players].includes(seat));
      const junkSeat = () => pick([0, players + 1, -1, 1.5, "1", null, undefined]);

      for (let number = 0; number < GAMES; number += 1) {
        let game = newGame(ROLES[players], 1 + below(players));
        const score = { good: 0, evil: 0 };
        let streak = 0;
        let approve = random();
        let pending = [];

        for (let count = 0; game.stage !== "over"; count += 1) {
          check(count < MAX_ACTIONS, "game does not end", game);
          deepFreeze(game);
          const { stage, step, leader } = game;
          let action;
          const bad = [];

          if (stage === "team") {
            const size = TEAM_SIZES[players][game.quest - 1];
            const team = shuffled(seats).slice(0, size);
            action = { type: "team", seat: leader, step, seats: team };
            bad.push([{ ...action, seat: pick(seats.filter((seat) => seat !== leader)) }, 403]);
            for (const list of [team.slice(1), [...team.slice(1), team[1]], [...team.slice(1), junkSeat()], "12", null]) {
              bad.push([{ ...action, seats: list }, 400]);
            }
            approve = random();
            pending = shuffled(seats);
          } else if (stage === "vote") {
            action = { type: "vote", seat: pending.pop(), step, approve: random() < approve };
            bad.push([{ ...action, seat: junkSeat() }, 403]);
            bad.push([{ ...action, approve: pick([0, 1, "true", null, undefined]) }, 400]);
            const voted = Object.keys(game.votes).map(Number);
            if (voted.length) bad.push([{ ...action, seat: pick(voted) }, 409]);
          } else if (stage === "quest") {
            const seat = pending.pop();
            action = { type: "quest", seat, step, success: good.includes(seat) || random() < 0.5 };
            bad.push([{ ...action, seat: pick(seats.filter((other) => !game.team.includes(other))) }, 403]);
            bad.push([{ ...action, success: pick([0, 1, "false", null, undefined]) }, 400]);
            const goodMember = game.team.find((member) => good.includes(member));
            if (goodMember) bad.push([{ ...action, seat: goodMember, success: false }, 403]);
            const played = Object.keys(game.cards).map(Number);
            if (played.length) bad.push([{ ...action, seat: pick(played), success: true }, 409]);
          } else {
            const assassin = ASSASSIN[players];
            const known = EVIL[players].filter((seat) => ROLES[players][seat - 1] !== "oberon");
            action = { type: "assassinate", seat: assassin, step, target: pick(seats.filter((seat) => !known.includes(seat))) };
            bad.push([{ ...action, seat: pick(seats.filter((seat) => seat !== assassin)) }, 403]);
            for (const target of [...known, junkSeat()]) bad.push([{ ...action, target }, 400]);
          }

          bad.push([{ ...action, step: step - 1 }, 409], [{ ...action, step: step + 1 }, 409], [{ type: "quit", step }, 400]);
          bad.push([stage === "vote" ? { type: "quest", seat: 1, step, success: true } : { type: "vote", seat: 1, step, approve: true }, 409]);
          mustRefuse(game, shuffled(bad).slice(0, 3));

          const previous = game;
          const next = applyAction(game, action);

          if (stage === "vote" && next.stage !== "vote") {
            const yes = Object.values(next.history.at(-1).votes).filter(Boolean).length;
            const approved = yes * 2 > players;
            check(next.history.at(-1).approved === approved, "vote result", next);
            streak = approved ? 0 : streak + 1;
            const rejectedStage = streak === 5 ? "over" : "team";
            check(next.stage === (approved ? "quest" : rejectedStage), "stage after the vote", next);
            if (approved) pending = shuffled(next.team);
          }
          if (stage === "quest" && next.stage !== "quest") {
            const cards = { ...previous.cards, [action.seat]: action.success };
            const fails = Object.values(cards).filter((success) => !success).length;
            const needed = players >= 7 && previous.quest === 4 ? 2 : 1;
            score[fails < needed ? "good" : "evil"] += 1;
            const result = {
              quest: previous.quest, team: previous.team, successes: previous.team.length - fails, fails, success: fails < needed,
            };
            check(same(next.results.at(-1), result), "quest result", next);
            check(next.leader === (previous.leader === players ? 1 : previous.leader + 1), "next leader", next);
          }

          check(next.step === (next.stage === stage ? step : step + 1), "step", next);
          check(next.results.filter((result) => result.success).length === score.good, "good score", next);
          check(next.results.filter((result) => !result.success).length === score.evil, "evil score", next);
          check(next.rejects >= 0 && next.rejects === streak && (next.rejects <= 4 || next.stage === "over"), "rejects", next);
          check(next.stage === "quest" || same(next.cards, {}), "cards left over", next);
          check(next.stage === "vote" || same(next.votes, {}), "votes left over", next);
          check(next.stage !== "assassin" || score.good === 3, "assassination too early", next);
          check(next.assassin === (next.stage === "assassin" ? ASSASSIN[players] : null), "assassin seat", next);
          game = next;
        }

        // The state has to survive being stored as JSON.
        expect(JSON.parse(JSON.stringify(game))).toStrictEqual(game);

        const { reason, winner, target } = game.ended;
        reasons.add(reason);
        if (reason === "assassination") {
          expect(score.good).toBe(3);
          expect(winner).toBe(target === 1 ? "evil" : "good");
          stabs.add(winner);
        } else {
          expect([winner, target]).toStrictEqual(["evil", null]);
          if (reason === "quests") expect(score.evil).toBe(3);
        }
        deepFreeze(game);
        mustRefuse(game, ["team", "vote", "quest", "assassinate"].map((type) => [{ type, seat: 1, step: game.step }, 409]));
        finished += 1;
      }
    }

    expect(finished).toBe(1200);
    expect([...reasons].sort()).toStrictEqual(["assassination", "quests", "rejects"]);
    expect([...stabs].sort()).toStrictEqual(["evil", "good"]);
    console.log(`random games: ${finished} finished, ${refused} actions refused`);
  }, 120_000);
});

describe("refusals before the quest", () => {
  const team = () => newGame(ROLES[5], 1);
  const vote = () => propose(newGame(ROLES[5], 1), [1, 2]);

  it("answers 400 to something that is not an action", () => {
    for (const action of [undefined, null, 5, "team", [], {}, { type: "quit" }, { type: "toString" }, { type: { toString: 1 } }]) {
      expectRule(team(), action, 400);
    }
  });

  it("answers 409 to the wrong step or stage", () => {
    for (const step of [0, 2, "1", undefined]) expectRule(team(), { type: "team", seat: 1, step, seats: [1, 2] }, 409);
    expectRule(team(), { type: "vote", seat: 1, step: 1, approve: true }, 409);
    expectRule(vote(), { type: "team", seat: 1, step: 2, seats: [1, 2] }, 409);
  });

  it("answers 403 to a seat that may not act", () => {
    for (const seat of [2, 0, "1", undefined]) expectRule(team(), { type: "team", seat, step: 1, seats: [1, 2] }, 403);
    for (const seat of [0, 6, 1.5, "1", "toString", null]) expectRule(vote(), { type: "vote", seat, step: 2, approve: true }, 403);
  });

  it("answers 400 to a vote that is not a boolean", () => {
    for (const approve of [undefined, null, 0, 1, "true", {}]) expectRule(vote(), { type: "vote", seat: 1, step: 2, approve }, 400);
  });

  it("answers 409 to a second vote", () => {
    const game = act(vote(), "vote", 1, { approve: true });
    for (const approve of [true, false]) expectRule(game, { type: "vote", seat: 1, step: 2, approve }, 409);
  });

  it("checks step, then seat, then content, then repetition", () => {
    expectRule(team(), { type: "team", seat: 2, step: 9, seats: null }, 409);
    expectRule(team(), { type: "team", seat: 2, step: 1, seats: null }, 403);
    expectRule(act(vote(), "vote", 1, { approve: true }), { type: "vote", seat: 1, step: 2, approve: "no" }, 400);
  });
});
