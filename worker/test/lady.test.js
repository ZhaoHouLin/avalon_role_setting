import { describe, expect, it } from "vitest";
import { newGame, RuleError, skipLady, sideOf } from "../src/game.js";
import { BASE_RULES, current, play, readMe, send, startedRoom } from "./helpers.js";
import { act, expectRule, quest, quests } from "./rules-kit.js";
import { edit, enterAll, stored } from "./socket.js";
import { gameOf, vanish } from "./table.js";

const SEVEN = ["merlin", "percival", "loyal", "loyal", "morgana", "assassin", "oberon"];
const withLady = (leader = 3) => newGame(SEVEN, leader, 1, { lady: true });

describe("the Lady of the Lake (rule book p. 8)", () => {
  it("starts with the player on the first leader's right", () => {
    expect(withLady(3).lady).toEqual({ holder: 2, used: [], checks: [] });
    expect(withLady(1).lady.holder).toBe(7);
  });

  it("is not in a game without her", () => {
    expect(newGame(SEVEN, 1)).not.toHaveProperty("lady");
    expect(quests(newGame(SEVEN, 1), "ss").stage).toBe("team");
  });

  it("is used right after the 2nd, 3rd and 4th quests, not after the 1st", () => {
    let game = quest(withLady(), "s");
    expect(game.stage).toBe("team");
    game = quest(game, "f");
    expect(game).toMatchObject({ stage: "lady", quest: 3 });
    game = act(game, "lady", game.lady.holder, { target: 4 });
    expect(game.stage).toBe("team");
    game = quest(game, "s");
    expect(game.stage).toBe("lady");
    game = act(game, "lady", 4, { target: 5 });
    game = quest(game, "f");
    expect(game).toMatchObject({ stage: "lady", quest: 5 });
    game = act(game, "lady", 5, { target: 1 });
    expect(game.lady.checks.map((check) => check.quest)).toEqual([2, 3, 4]);
    game = quest(game, "s");
    expect(game.stage).toBe("assassin");
  });

  it("is not used when the quest ends the game or leads to the assassination", () => {
    let game = quests(withLady(), "ff");
    game = act(game, "lady", game.lady.holder, { target: 4 });
    expect(quest(game, "f").stage).toBe("over");
    game = quests(withLady(), "ss");
    game = act(game, "lady", game.lady.holder, { target: 4 });
    expect(quest(game, "s").stage).toBe("assassin");
  });

  it("tells the side, then passes to the one examined, who cannot look back at the one before", () => {
    let game = quests(withLady(3), "sf");
    const step = game.step;
    game = act(game, "lady", 2, { target: 6 });
    expect(game.lady).toEqual({ holder: 6, used: [2], checks: [{ quest: 2, holder: 2, target: 6, side: "evil" }] });
    expect(game.step).toBe(step + 1);
    game = quest(game, "s");
    expectRule(expect, RuleError, game, "lady", 6, { target: 2 }, 400);
    game = act(game, "lady", 6, { target: 1 });
    expect(game.lady.checks[1]).toEqual({ quest: 3, holder: 6, target: 1, side: "good" });
  });

  it("refuses anyone but the holder, the holder's own seat, a seat that is not there, and the wrong moment", () => {
    const game = quests(withLady(3), "sf");
    expectRule(expect, RuleError, game, "lady", 1, { target: 4 }, 403);
    for (const target of [2, 0, 8, "4", null]) expectRule(expect, RuleError, game, "lady", 2, { target }, 400);
    expectRule(expect, RuleError, withLady(3), "lady", 2, { target: 4 }, 409);
    expectRule(expect, RuleError, { ...game, step: game.step }, "lady", 2, { target: 4, step: game.step - 1 }, 409);
  });

  it("stays with the holder when the step is skipped, and nobody is examined", () => {
    const game = skipLady(quests(withLady(3), "sf"));
    expect(game.stage).toBe("team");
    expect(game.lady).toEqual({ holder: 2, used: [], checks: [{ quest: 2, holder: 2, target: null }] });
  });

  it("sees the side a Lancelot is on now", () => {
    const roles = ["merlin", "percival", "loyal", "lancelot-good", "assassin", "morgana", "lancelot-evil"];
    let game = newGame(roles, 2, 1, { lady: true, lancelot: 1, deck: [true, false, false, false, true] });
    game = quests(game, "ss");
    game = act(game, "lady", 1, { target: 4 });
    expect(game.lady.checks[0].side).toBe("good");
    // The card for quest 3 is turned after the Lady: now the Lancelot is evil.
    expect(sideOf(game, 4)).toBe("evil");
    game = quest(game, "f");
    game = act(game, "lady", 4, { target: 7 });
    expect(game.lady.checks[1].side).toBe("good");
  });
});

describe("the Lady of the Lake over HTTP", () => {
  // Seven players with the Lady on, put right after the second quest.
  async function atTheLady() {
    const room = await startedRoom(7, { ...BASE_RULES, lady: true });
    await edit(room, (value) => {
      const results = [1, 2].map((quest) => ({ quest, team: [1, 2], successes: 2, fails: 0, success: true }));
      Object.assign(value.game, { stage: "lady", quest: 3, step: value.game.step + 1, results });
    });
    const game = await current(room);
    return { room, holder: game.lady.holder, step: game.step };
  }

  it("is held by a seat everybody can see", async () => {
    const room = await startedRoom(7, { ...BASE_RULES, lady: true });
    const { leader, lady } = await current(room);
    expect(lady).toEqual({ holder: leader === 1 ? 7 : leader - 1, used: [], checks: [] });
    for (const session of room.sessions) expect((await readMe(room, session)).game.lady).toEqual(lady);
  });

  it("is on by default from 7 players and off below", async () => {
    expect((await current(await startedRoom(7, null))).lady).not.toBeNull();
    expect((await current(await startedRoom(6, null))).lady).toBeNull();
  });

  it("tells the side to the holder alone; the others learn who looked at whom", async () => {
    const { room, holder, step } = await atTheLady();
    const target = holder === 1 ? 2 : 1;
    const answer = await play(room, holder, "lady", { step, seat: target });
    const side = (await readMe(room, room.sessions[target - 1])).role.allegiance;
    expect(answer.game.lady.checks).toEqual([{ quest: 2, holder, target, side }]);
    for (const [index, session] of room.sessions.entries()) {
      if (index + 1 === holder) continue;
      const { game } = await readMe(room, session);
      expect(game.lady).toEqual({ holder: target, used: [holder], checks: [{ quest: 2, holder, target }] });
      expect(JSON.stringify(game.lady)).not.toMatch(/good|evil/);
    }
    const shared = await (await room.call(`/api/rooms/${room.code}`)).json();
    expect(JSON.stringify(shared)).not.toMatch(/"side"|checks/);
  });

  it("answers 403 to another seat and 400 to the holder's own seat", async () => {
    const { room, holder, step } = await atTheLady();
    const other = holder === 1 ? 2 : 1;
    expect((await send(room.call, room.code, room.sessions[other - 1], "lady", { step, seat: 3 })).status).toBe(403);
    expect((await send(room.call, room.code, room.sessions[holder - 1], "lady", { step, seat: holder })).status).toBe(400);
    expect((await send(room.call, room.code, room.sessions[holder - 1], "lady", { step, seat: "3" })).status).toBe(400);
  });

  it("sends each connected phone its own view: only the holder's says what was seen", async () => {
    const { room, holder, step } = await atTheLady();
    const connections = await enterAll(room);
    // Each connection also hears of everybody who connected after it.
    for (const [index, connection] of connections.entries()) {
      for (let later = index + 1; later < room.sessions.length; later += 1) await connection.next();
    }
    const target = holder === 7 ? 6 : 7;
    await play(room, holder, "lady", { step, seat: target });
    for (const [index, connection] of connections.entries()) {
      const message = await connection.next();
      const { checks } = message.state.game.lady;
      expect(checks).toHaveLength(1);
      if (index + 1 === holder) expect(checks[0].side).toMatch(/^(good|evil)$/);
      else expect(JSON.stringify(message.state.game.lady)).not.toMatch(/side|good|evil/);
    }
  });

  it("is skipped when the holder has been offline for 2 minutes, and stays with the holder", async () => {
    const { room, holder } = await atTheLady();
    room.connections = await enterAll(room);
    await vanish(room, holder);
    const game = await gameOf(room);
    expect(game.stage).toBe("team");
    expect(game.lady).toEqual({ holder, used: [], checks: [{ quest: 2, holder, target: null }] });
    expect((await stored(room)).live.notices.some((notice) => notice.type === "lady-skipped")).toBe(true);
  });

  it("can be skipped by the host after 3 minutes like any other step", async () => {
    const { room, holder, step } = await atTheLady();
    await edit(room, (value) => { value.stepAt -= 180_000; });
    expect((await send(room.call, room.code, room.host, "skip", { step })).status).toBe(200);
    const game = await gameOf(room);
    expect(game.stage).toBe("team");
    expect(game.lady.checks).toEqual([{ quest: 2, holder, target: null }]);
  });
});
