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
      rejects: 4,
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
