// Pure game rules: no network, storage, clock or randomness. The state is a plain
// JSON object and seats are numbered from 1.

import { getKnowledge, ROLES } from "../../app/utils/avalon.js";

// Team size of quests 1 to 5, by player count.
const TEAM_SIZES = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 4, 5, 5],
};
// Who names Merlin when the seat before them cannot, among those evil at the time.
const HEIRS = ["assassin", "mordred", "morgana", "oberon", "minion", "lancelot-evil", "lancelot-good"];
const MAX_REJECTS = 5;
const QUESTS_TO_WIN = 3;
// The Lady of the Lake is used right after these quests (rule book p. 8).
const LADY_AFTER = [2, 3, 4];
// A loyalty card is turned before each quest from this one on.
const FIRST_FLIP = 3;
// The loyalty deck: three cards that change nothing and two that switch the Lancelots.
export const LOYALTY_DECK = Object.freeze([false, false, false, true, true]);
const STAGE_FOR_ACTION = { team: "team", vote: "vote", quest: "quest", assassinate: "assassin", lady: "lady" };

export class RuleError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "RuleError";
    this.status = status;
  }
}

const isSeat = (game, seat) => Number.isInteger(seat) && seat >= 1 && seat <= game.roles.length;
const nextSeat = (game) => (game.leader % game.roles.length) + 1;
const allSeats = (game) => game.roles.map((_, index) => index + 1);
const isLancelot = (game, seat) => game.roles[seat - 1].startsWith("lancelot-");

export const teamSize = (game) => TEAM_SIZES[game.roles.length][game.quest - 1];
export const failsNeeded = (game) => (game.roles.length >= 7 && game.quest === 4 ? 2 : 1);

// The side a seat is on now: each switch trades the two Lancelots' sides.
export function sideOf(game, seat) {
  const side = ROLES[game.roles[seat - 1]].allegiance;
  if (!game.lancelot?.switched || !isLancelot(game, seat)) return side;
  return side === "good" ? "evil" : "good";
}
const isEvil = (game, seat) => sideOf(game, seat) === "evil";

// In the second Lancelot game an evil Lancelot has no choice on a quest.
export const mustFail = (game, seat) => game.lancelot?.variant === 2 && isLancelot(game, seat) && isEvil(game, seat);

// Whom the holder of the Lady of the Lake may examine: not themselves, nor anyone who has used her.
export const ladyTargets = (game) => allSeats(game).filter((seat) => seat !== game.lady.holder && !game.lady.used.includes(seat));

// `lady` turns on the Lady of the Lake. `lancelot` is the Lancelot game (1, 2 or 3) when the pair is
// dealt, and `deck` the shuffled loyalty deck it needs (games 1 and 2).
export function newGame(roleIds, leader, step = 1, { lady = false, lancelot = null, deck = null } = {}) {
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
  // Given to the player on the first leader's right; seats go round clockwise.
  if (lady) game.lady = { holder: leader === 1 ? roleIds.length : leader - 1, used: [], checks: [] };
  if (lancelot) {
    if (!roleIds.includes("lancelot-good") || !roleIds.includes("lancelot-evil")) throw new RuleError(400, "Lancelot needs both cards");
    if (![1, 2, 3].includes(lancelot)) throw new RuleError(400, "Unknown Lancelot game");
    const cards = deck ?? [...LOYALTY_DECK];
    game.lancelot = { variant: lancelot, flips: [], switched: false };
    // Game 1 turns the deck one card at a time; game 2 shows the cards for quests 3 to 5 from the start.
    if (lancelot === 1) game.lancelot.deck = [...cards];
    if (lancelot === 2) game.lancelot.plan = cards.slice(0, 5 - FIRST_FLIP + 1);
  }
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

// A new quest begins: from the third on, a loyalty card is turned for all to see.
function beginQuest(game) {
  const lancelot = game.lancelot;
  if (lancelot && lancelot.variant !== 3 && game.quest >= FIRST_FLIP) {
    const change = lancelot.variant === 1 ? lancelot.deck.shift() : lancelot.plan[game.quest - FIRST_FLIP];
    lancelot.flips.push({ quest: game.quest, change });
    if (change) lancelot.switched = !lancelot.switched;
  }
  advance(game, "team");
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
    if (!success && !isEvil(game, seat)) throw new RuleError(403, "Good players cannot fail a quest");
    if (success && mustFail(game, seat)) throw new RuleError(403, "This Lancelot must fail");
    if (Object.hasOwn(game.cards, seat)) throw new RuleError(409, "Already played");
    return (next) => {
      next.cards[seat] = success;
      if (Object.keys(next.cards).length === next.team.length) settleQuest(next);
    };
  },

  assassinate(game, { seat, target }) {
    if (seat !== game.assassin) throw new RuleError(403, "Only the assassin can do this");
    // What each seat was shown at the start, which a switch does not change.
    const roles = game.roles.map((id, index) => ({ id, seat: index + 1, allegiance: ROLES[id].allegiance }));
    // Whoever has taken over rules out only what their own role already knows.
    const known = getKnowledge(game.roles[seat - 1], roles, { lancelot: game.lancelot?.variant });
    if (!isSeat(game, target) || target === seat || known.includes(target)) {
      throw new RuleError(400, "Not a possible target");
    }
    return (next) => {
      const hit = next.roles[target - 1] === "merlin";
      end(next, hit ? "evil" : "good", "assassination", target);
    };
  },

  // The holder learns the side the seat is on now; everybody learns who looked at whom.
  lady(game, { seat, target }) {
    if (seat !== game.lady.holder) throw new RuleError(403, "Only the holder of the Lady of the Lake can do this");
    if (!ladyTargets(game).includes(target)) throw new RuleError(400, "Not a possible target");
    return (next) => {
      next.lady.checks.push({ quest: next.quest - 1, holder: seat, target, side: sideOf(next, target) });
      next.lady.used.push(seat);
      next.lady.holder = target;
      beginQuest(next);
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
    if (game.lady && LADY_AFTER.includes(game.results.length)) advance(game, "lady");
    else beginQuest(game);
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

// An absent player plays what a player in their place would have to: success, unless the rules
// leave no choice but to fail.
export const playForAbsent = (game, seats) => changed(game, (next) => {
  for (const seat of seats) next.cards[seat] = !mustFail(next, seat);
  if (Object.keys(next.cards).length === next.team.length) settleQuest(next);
});

// The Lady of the Lake is not used this time and stays where she is.
export const skipLady = (game) => changed(game, (next) => {
  next.lady.checks.push({ quest: next.quest - 1, holder: next.lady.holder, target: null });
  beginQuest(next);
});

export const evilSeats = (game) => allSeats(game).filter((seat) => isEvil(game, seat));

// The evil seat to name Merlin instead of the current one, or null.
export function assassinationHeir(game, available) {
  const heir = HEIRS.flatMap((id) => allSeats(game).filter((seat) => game.roles[seat - 1] === id))
    .find((seat) => isEvil(game, seat) && seat !== game.assassin && !game.skipped?.includes(seat) && available(seat));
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
