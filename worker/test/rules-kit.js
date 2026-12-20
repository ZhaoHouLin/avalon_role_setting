// Plays a game from the rules alone, for the tests of the Lady of the Lake and Lancelot.
import { applyAction, evilSeats, failsNeeded, mustFail, teamSize } from "../src/game.js";

export const act = (game, type, seat, fields = {}) => applyAction(game, { type, seat, step: game.step, ...fields });

export const seatsOf = (game) => game.roles.map((_, index) => index + 1);

// Proposes and approves a team, then plays it: "s" succeeds and "f" fails the quest. Evil seats go
// first on a team that is to fail and last on one that is to succeed.
export function quest(game, outcome) {
  const evil = evilSeats(game);
  const good = seatsOf(game).filter((seat) => !evil.includes(seat));
  const team = (outcome === "f" ? [...evil, ...good] : [...good, ...evil]).slice(0, teamSize(game));
  let next = act(game, "team", game.leader, { seats: team });
  for (const seat of seatsOf(next)) next = act(next, "vote", seat, { approve: true });
  let fails = outcome === "f" ? failsNeeded(next) : 0;
  for (const seat of team) {
    const fail = mustFail(next, seat) || (fails > 0 && evil.includes(seat));
    if (fail) fails -= 1;
    next = act(next, "quest", seat, { success: !fail });
  }
  return next;
}

export const quests = (game, outcomes) => [...outcomes].reduce(quest, game);

export function expectRule(expect, RuleError, game, type, seat, fields, status) {
  let thrown;
  try { act(game, type, seat, fields); } catch (cause) { thrown = cause; }
  expect(thrown).toBeInstanceOf(RuleError);
  expect(thrown.status).toBe(status);
}
