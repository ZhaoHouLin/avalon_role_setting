import { describe, expect, it } from "vitest";
import { getKnowledge } from "../../app/utils/avalon.js";
import {
  assassinationHeir, evilSeats, mustFail, newGame, playForAbsent, RuleError, sideOf,
} from "../src/game.js";
import { BASE_RULES, current, readMe, startedRoom } from "./helpers.js";
import { act, expectRule, quest, quests } from "./rules-kit.js";

// Seat 4 is the good Lancelot and seat 7 the evil one.
const ROLES = ["merlin", "percival", "loyal", "lancelot-good", "assassin", "morgana", "lancelot-evil"];
const GOOD_L = 4;
const EVIL_L = 7;
const lancelot = (variant, deck = [true, false, true, false, false], lady = false) => newGame(ROLES, 1, 1, { lancelot: variant, deck, lady });

describe("Lancelot, the switching game (1)", () => {
  it("keeps the deck hidden in the state and turns nothing before the 3rd quest", () => {
    const game = lancelot(1);
    expect(game.lancelot).toEqual({ variant: 1, flips: [], switched: false, deck: [true, false, true, false, false] });
    expect(quests(game, "s").lancelot.flips).toEqual([]);
    expect(quests(game, "sf").lancelot.flips).toEqual([{ quest: 3, change: true }]);
  });

  it("turns one card before each of quests 3, 4 and 5, and each Switch trades the sides", () => {
    let game = quests(lancelot(1), "sf");
    expect(game.stage).toBe("team");
    game = quest(quests(lancelot(1), "sf"), "s");
    expect(game.lancelot.flips).toEqual([{ quest: 3, change: true }, { quest: 4, change: false }]);
    expect(game.lancelot.switched).toBe(true);
    expect(game.lancelot.deck).toEqual([true, false, false]);
    expect([sideOf(game, GOOD_L), sideOf(game, EVIL_L)]).toEqual(["evil", "good"]);
    expect(evilSeats(game)).toEqual([4, 5, 6]);
    game = quest(game, "f");
    expect(game.lancelot.flips.at(-1)).toEqual({ quest: 5, change: true });
    expect(game.lancelot.switched).toBe(false);
  });

  it("turns no card when a team is rejected, nor once the game is decided", () => {
    let game = quests(lancelot(1), "sf");
    const flips = game.lancelot.flips.length;
    game = act(game, "team", game.leader, { seats: [1, 2, 3] });
    for (let seat = 1; seat <= 7; seat += 1) game = act(game, "vote", seat, { approve: false });
    expect(game.lancelot.flips).toHaveLength(flips);
    expect(quests(lancelot(1), "fff").lancelot.flips).toHaveLength(1);
    expect(quests(lancelot(1), "sss").stage).toBe("assassin");
    expect(quests(lancelot(1), "sss").lancelot.flips).toHaveLength(1);
  });

  it("turns the card after the Lady of the Lake has been used", () => {
    let game = quests(lancelot(1, undefined, true), "ss");
    expect(game.stage).toBe("lady");
    expect(game.lancelot.flips).toEqual([]);
    game = act(game, "lady", game.lady.holder, { target: 2 });
    expect(game.lancelot.flips).toEqual([{ quest: 3, change: true }]);
  });

  it("lets a Lancelot play what his side allows now: good only success, evil either", () => {
    const before = quests(lancelot(1, [false, false, false, true, true]), "sf");
    let game = act(before, "team", before.leader, { seats: [GOOD_L, EVIL_L, 1] });
    for (let seat = 1; seat <= 7; seat += 1) game = act(game, "vote", seat, { approve: true });
    expectRule(expect, RuleError, game, "quest", GOOD_L, { success: false }, 403);
    expect(act(game, "quest", EVIL_L, { success: true }).cards[EVIL_L]).toBe(true);

    const after = quests(lancelot(1), "sf");
    game = act(after, "team", after.leader, { seats: [GOOD_L, EVIL_L, 1] });
    for (let seat = 1; seat <= 7; seat += 1) game = act(game, "vote", seat, { approve: true });
    expectRule(expect, RuleError, game, "quest", EVIL_L, { success: false }, 403);
    expect(act(game, "quest", GOOD_L, { success: false }).cards[GOOD_L]).toBe(false);
  });

  it("hands the assassination only to someone evil now", () => {
    const game = { ...quests(lancelot(1), "sf"), assassin: 5, stage: "assassin" };
    expect(assassinationHeir(game, (seat) => seat !== 6)).toBe(GOOD_L);
    expect(assassinationHeir(game, (seat) => seat === EVIL_L)).toBeNull();
  });
});

describe("Lancelot, the open game (2)", () => {
  it("shows the cards for quests 3 to 5 from the start and follows them", () => {
    let game = lancelot(2, [false, true, false, true, true]);
    expect(game.lancelot).toEqual({ variant: 2, flips: [], switched: false, plan: [false, true, false] });
    game = quests(game, "sfs");
    expect(game.lancelot.flips).toEqual([{ quest: 3, change: false }, { quest: 4, change: true }]);
    expect(game.lancelot.switched).toBe(true);
  });

  it("makes the evil Lancelot fail, even when he plays for an absent player", () => {
    const start = lancelot(2, [false, false, false, true, true]);
    let game = act(start, "team", start.leader, { seats: [EVIL_L, 1] });
    for (let seat = 1; seat <= 7; seat += 1) game = act(game, "vote", seat, { approve: true });
    expect(mustFail(game, EVIL_L)).toBe(true);
    expect(mustFail(game, 6)).toBe(false);
    expectRule(expect, RuleError, game, "quest", EVIL_L, { success: true }, 403);
    expect(playForAbsent(game, [EVIL_L]).cards[EVIL_L]).toBe(false);
    expect(playForAbsent(game, [EVIL_L, 1]).results[0]).toMatchObject({ fails: 1, success: false });
  });
});

describe("Lancelot, the game where they know each other (3)", () => {
  it("never turns a card or switches", () => {
    const game = quests(lancelot(3), "sfsf");
    expect(game.lancelot).toEqual({ variant: 3, flips: [], switched: false });
  });

  it("refuses a game with only one Lancelot or an unknown game", () => {
    expect(() => newGame(["merlin", "percival", "loyal", "assassin", "lancelot-evil"], 1, 1, { lancelot: 1 })).toThrow(RuleError);
    expect(() => newGame(ROLES, 1, 1, { lancelot: 4 })).toThrow(RuleError);
  });
});

describe("what each role knows of the Lancelots", () => {
  const roles = ROLES.map((id, index) => ({ id, seat: index + 1, allegiance: id === "lancelot-evil" || ["assassin", "morgana"].includes(id) ? "evil" : "good" }));
  it("lets evil and Merlin see the evil Lancelot, who sees nobody", () => {
    expect(getKnowledge(roles.find((role) => role.id === "merlin").seat, roles)).toEqual([5, 6, 7]);
    expect(getKnowledge(roles.find((role) => role.id === "assassin").seat, roles)).toEqual([6, 7]);
    expect(getKnowledge(roles.find((role) => role.id === "lancelot-evil").seat, roles)).toEqual([]);
    expect(getKnowledge(roles.find((role) => role.id === "lancelot-good").seat, roles)).toEqual([]);
    expect(getKnowledge(roles.find((role) => role.id === "percival").seat, roles)).toEqual([1, 6]);
  });

  it("lets the Lancelots of game 3 know each other", () => {
    expect(getKnowledge(roles.find((role) => role.id === "lancelot-good").seat, roles, { lancelot: 3 })).toEqual([7]);
    expect(getKnowledge(roles.find((role) => role.id === "lancelot-evil").seat, roles, { lancelot: 3 })).toEqual([4]);
  });

  it("keeps the assassin from naming the evil Lancelot he saw, but not the good one", () => {
    let game = { ...quests(lancelot(1, [false, false, false, false, false]), "sfs"), stage: "assassin", assassin: 5 };
    game = { ...game, step: game.step };
    expectRule(expect, RuleError, game, "assassinate", 5, { target: EVIL_L }, 400);
    expect(act(game, "assassinate", 5, { target: GOOD_L }).ended).toEqual({ winner: "good", reason: "assassination", target: GOOD_L });
  });
});

describe("Lancelot over HTTP", () => {
  it("tells each player only their own side, and never the deck", async () => {
    const room = await startedRoom(7, { ...BASE_RULES, roles: ["percival", "morgana", "lancelot"], lancelot: 1 });
    const views = [];
    for (const session of room.sessions) views.push(await readMe(room, session));
    for (const view of views) {
      expect(view.game.side).toBe(view.role.allegiance);
      expect(view.game.lancelot).toEqual({ variant: 1, flips: [], switched: false, left: 5 });
      expect(view.game.setup).toEqual({ roles: ["merlin", "percival", "loyal", "morgana", "assassin", "lancelot-good", "lancelot-evil"], lady: false, lancelot: 1 });
      expect(JSON.stringify(view.game)).not.toMatch(/deck|plan/);
    }
    const ids = views.map((view) => view.role.id);
    const evilL = ids.indexOf("lancelot-evil") + 1;
    const goodL = ids.indexOf("lancelot-good") + 1;
    expect(views[evilL - 1].role.knows).toEqual([]);
    expect(views[goodL - 1].role.knows).toEqual([]);
    expect(views[ids.indexOf("assassin")].role.knows).toEqual([ids.indexOf("morgana") + 1, evilL].sort((a, b) => a - b));
    expect(views[ids.indexOf("merlin")].role.knows).toEqual([ids.indexOf("morgana") + 1, ids.indexOf("assassin") + 1, evilL].sort((a, b) => a - b));
    expect(views[goodL - 1].role.description).toContain("換邊");
  });

  it("shows game 2's cards to everybody and lets game 3's Lancelots know each other", async () => {
    const open = await startedRoom(7, { ...BASE_RULES, roles: ["percival", "morgana", "lancelot"], lancelot: 2 });
    const { lancelot: plan } = await current(open);
    expect(plan.plan).toHaveLength(3);
    expect(plan.plan.filter(Boolean).length).toBeLessThanOrEqual(2);

    const known = await startedRoom(7, { ...BASE_RULES, roles: ["percival", "morgana", "lancelot"], lancelot: 3 });
    const views = [];
    for (const session of known.sessions) views.push(await readMe(known, session));
    const ids = views.map((view) => view.role.id);
    expect(views[ids.indexOf("lancelot-good")].role.knows).toEqual([ids.indexOf("lancelot-evil") + 1]);
    expect(views[ids.indexOf("lancelot-evil")].role.knows).toEqual([ids.indexOf("lancelot-good") + 1]);
    expect(views[0].game.lancelot).toEqual({ variant: 3, flips: [], switched: false });
  });
});
