// Pure game rules: no network, storage, clock or randomness. The state is a plain
// JSON object and seats are numbered from 1.

import { getKnowledge, ROLE_SETS } from "../../app/utils/avalon.js";

// The 10 player set holds every evil role.
const EVIL_ROLES = new Set(ROLE_SETS[10].filter((role) => role.allegiance === "evil").map((role) => role.id));

// Team size of quests 1 to 5, by player count.
const TEAM_SIZES = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 4, 5, 5],
};
const HEIRS = ["assassin", "mordred", "morgana", "oberon"];
const MAX_REJECTS = 5;
const QUESTS_TO_WIN = 3;
const STAGE_FOR_ACTION = { team: "team", vote: "vote", quest: "quest", assassinate: "assassin" };

export class RuleError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "RuleError";
    this.status = status;
  }
}

const isSeat = (game, seat) => Number.isInteger(seat) && seat >= 1 && seat <= game.roles.length;
const nextSeat = (game) => (game.leader % game.roles.length) + 1;

export const teamSize = (game) => TEAM_SIZES[game.roles.length][game.quest - 1];
export const failsNeeded = (game) => (game.roles.length >= 7 && game.quest === 4 ? 2 : 1);

export function newGame(roleIds, leader, step = 1) {
  if (!Array.isArray(roleIds) || !Object.hasOwn(TEAM_SIZES, roleIds.length)) {
    throw new RuleError(400, "Unsupported player count");
  }
  const game = {
    step,
    stage: "team",
    roles: [...roleIds],
    quest: 1,
    leader,
    rejects: 0,
    team: null,
    votes: {},
    cards: {},
    history: [],
    results: [],
    assassin: null,
    ended: null,
  };
  if (!isSeat(game, leader)) throw new RuleError(400, "Leader must be a seat");
  return game;
}

export function tallyVotes(votes) {
  const cast = Object.values(votes);
  return cast.filter((approve) => approve === true).length * 2 > cast.length;
}

function advance(game, stage) {
  game.stage = stage;
  game.step += 1;
}

function end(game, winner, reason, target = null) {
  game.ended = { winner, reason, target };
  game.assassin = null;
  advance(game, "over");
}

// Each handler checks who is acting, then what was sent, then repetition, and
// only then returns the change to make to a copy of the state.
const HANDLERS = {
  team(game, { seat, seats }) {
    if (seat !== game.leader) throw new RuleError(403, "Only the leader picks the team");
    const size = teamSize(game);
    // The length is checked first so a huge list is never copied, and Array.from
    // turns holes into undefined so that every() cannot skip them.
    if (!Array.isArray(seats) || seats.length !== size
      || !Array.from(seats).every((member) => isSeat(game, member))
      || new Set(seats).size !== size) {
      throw new RuleError(400, `The team needs ${size} different seats`);
    }
    return (next) => {
      next.team = [...seats].sort((a, b) => a - b);
      advance(next, "vote");
    };
  },

  vote(game, { seat, approve }) {
    if (!isSeat(game, seat)) throw new RuleError(403, "Not a player in this game");
    if (typeof approve !== "boolean") throw new RuleError(400, "approve must be a boolean");
    if (Object.hasOwn(game.votes, seat)) throw new RuleError(409, "Already voted");
    return (next) => {
      next.votes[seat] = approve;
      if (Object.keys(next.votes).length === next.roles.length) settleVote(next);
    };
  },

  quest(game, { seat, success }) {
    if (!game.team.includes(seat)) throw new RuleError(403, "Not on this quest");
    if (typeof success !== "boolean") throw new RuleError(400, "success must be a boolean");
    if (!success && !EVIL_ROLES.has(game.roles[seat - 1])) throw new RuleError(403, "Good players cannot fail a quest");
    if (Object.hasOwn(game.cards, seat)) throw new RuleError(409, "Already played");
    return (next) => {
      next.cards[seat] = success;
      if (Object.keys(next.cards).length === next.team.length) settleQuest(next);
    };
  },

  assassinate(game, { seat, target }) {
    if (seat !== game.assassin) throw new RuleError(403, "Only the assassin can do this");
    const roles = game.roles.map((id, index) => ({ id, seat: index + 1, allegiance: EVIL_ROLES.has(id) ? "evil" : "good" }));
    // Whoever has taken over rules out only what their own role already knows.
    if (!isSeat(game, target) || target === seat || getKnowledge(game.roles[seat - 1], roles).includes(target)) {
      throw new RuleError(400, "Not a possible target");
    }
    return (next) => {
      const hit = next.roles[target - 1] === "merlin";
      end(next, hit ? "evil" : "good", "assassination", target);
    };
  },
};

function settleVote(game) {
  const approved = tallyVotes(game.votes);
  game.history.push({ quest: game.quest, leader: game.leader, team: [...game.team], votes: game.votes, approved });
  game.votes = {};
  if (approved) {
    game.rejects = 0;
    advance(game, "quest");
    return;
  }
  game.team = null;
  game.rejects += 1;
  if (game.rejects === MAX_REJECTS) {
    end(game, "evil", "rejects");
    return;
  }
  game.leader = nextSeat(game);
  advance(game, "team");
}

function settleQuest(game) {
  const fails = Object.values(game.cards).filter((success) => !success).length;
  game.results.push({
    quest: game.quest, team: game.team, successes: game.team.length - fails, fails, success: fails < failsNeeded(game),
  });
  game.cards = {};
  game.team = null;
  game.leader = nextSeat(game);

  const won = game.results.filter((result) => result.success).length;
  if (game.results.length - won === QUESTS_TO_WIN) {
    end(game, "evil", "quests");
  } else if (won === QUESTS_TO_WIN) {
    game.assassin = game.roles.indexOf("assassin") + 1;
    advance(game, "assassin");
  } else {
    game.quest += 1;
    advance(game, "team");
  }
}

// What follows moves a game on in place of players who are not going to act.
// Each returns a changed copy; who counts as absent is for the caller to say.

function changed(game, change) {
  const next = structuredClone(game);
  change(next);
  return next;
}

// The lead passes without the team counting as rejected.
export const skipLeader = (game, leader) => changed(game, (next) => {
  next.leader = leader;
  advance(next, "team");
});

// Settles the vote with the votes there are.
export const closeVote = (game) => changed(game, settleVote);

export const playForAbsent = (game, seats) => changed(game, (next) => {
  for (const seat of seats) next.cards[seat] = true;
  if (Object.keys(next.cards).length === next.team.length) settleQuest(next);
});

export const evilSeats = (game) => game.roles.flatMap((id, index) => (EVIL_ROLES.has(id) ? [index + 1] : []));

// The evil seat to name Merlin instead of the current one, or null.
export function assassinationHeir(game, available) {
  const heir = HEIRS.map((id) => game.roles.indexOf(id) + 1).find((seat) => seat > 0
    && seat !== game.assassin && !game.skipped?.includes(seat) && available(seat));
  return heir ?? null;
}

// The step stays, so that nobody else can tell. A seat that was skipped, not
// merely absent, does not get another turn.
export const passAssassination = (game, heir, { skipped = false } = {}) => changed(game, (next) => {
  if (skipped) next.skipped = [...(next.skipped ?? []), next.assassin];
  next.assassin = heir;
});

export const forfeitAssassination = (game) => changed(game, (next) => end(next, "good", "assassination"));

export function applyAction(game, action) {
  const type = action?.type;
  if (typeof type !== "string" || !Object.hasOwn(HANDLERS, type)) throw new RuleError(400, "Unknown action");
  if (game.stage !== STAGE_FOR_ACTION[type] || action.step !== game.step) {
    throw new RuleError(409, "The game has moved on");
  }
  const change = HANDLERS[type](game, action);
  const next = structuredClone(game);
  change(next);
  return next;
}
