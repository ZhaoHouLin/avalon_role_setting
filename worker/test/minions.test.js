import { describe, expect, it } from "vitest";
import { newGame, passAssassination, RuleError } from "../src/game.js";
import { readMe, startedRoom } from "./helpers.js";
import { act, expectRule, quests } from "./rules-kit.js";
import { stored } from "./socket.js";

// Written out here, not taken from the game code: the evil players who see each other at night
// see every evil seat but their own and Oberon's, whatever role the other seat holds.
const EVIL = ["assassin", "morgana", "mordred", "oberon", "minion", "lancelot-evil"];
const SEES_EVIL = ["assassin", "morgana", "mordred", "minion"];
function expectedKnows(roles, seat) {
  if (!SEES_EVIL.includes(roles[seat - 1])) return null;
  return roles.map((id, index) => index + 1).filter((other) => other !== seat && EVIL.includes(roles[other - 1]) && roles[other - 1] !== "oberon");
}

describe("two or more minions", () => {
  // Nothing ticked: every evil place but the assassin's goes to a minion. Then mixes with other roles.
  it.each([
    [5, []], [6, []], [7, []], [8, []], [9, []], [10, []],
    [8, ["morgana"]], [10, ["oberon"]], [9, ["percival", "mordred"]],
  ])("each see the whole evil team but themselves when %i players are dealt %j", async (count, roles) => {
    const room = await startedRoom(count, { roles, lady: false, lancelot: 1 });
    const dealt = (await stored(room)).game.roles;
    const minions = dealt.filter((id) => id === "minion").length;
    expect(minions).toBe({ 5: 1, 6: 1, 7: 2, 8: 2, 9: 2, 10: 3 }[count] - roles.filter((id) => EVIL.includes(id)).length);
    for (const [index, session] of room.sessions.entries()) {
      const seat = index + 1;
      const { role } = await readMe(room, session);
      const want = expectedKnows(dealt, seat);
      if (want) expect(role.knows, `seat ${seat}, ${dealt[seat - 1]}`).toEqual(want);
      if (want) expect(role.knows).not.toContain(seat);
    }
  });
});

describe("a minion who takes over the assassination", () => {
  // Seats 5 and 6 are minions and 7 the assassin, who has gone: either minion may be handed the knife.
  const ROLES = ["merlin", "percival", "loyal", "loyal", "minion", "minion", "assassin"];
  const handedTo = (heir) => passAssassination(quests(newGame(ROLES, 1), "sss"), heir);

  it.each([[5, [6, 7]], [6, [5, 7]]])("in seat %i may not name themselves or the evil seats %j", (heir, teammates) => {
    const game = handedTo(heir);
    expect(game.stage).toBe("assassin");
    expect(game.assassin).toBe(heir);
    for (const target of [heir, ...teammates]) expectRule(expect, RuleError, game, "assassinate", heir, { target }, 400);
  });

  it.each([5, 6])("in seat %i may name any good seat, and finds Merlin in seat 1", (heir) => {
    for (const target of [1, 2, 3, 4]) {
      const over = act(handedTo(heir), "assassinate", heir, { target });
      expect(over.ended).toStrictEqual({ winner: target === 1 ? "evil" : "good", reason: "assassination", target });
    }
  });
});
