import { describe, expect, it } from "vitest";
import { closeVote } from "../src/game.js";
import { play, propose, readMe } from "./helpers.js";
import { backdate, edit, enter, inRoom, MINUTE, ring, SECOND, stored } from "./socket.js";
import {
  attempt, canAssassinate, close, FIVE, gameOf, table, TEN, toAssassination, vanish, vote,
} from "./table.js";

const noticesOf = async (room) => (await stored(room)).live.notices.map(({ type, name }) => ({ type, name }));

describe("an offline leader", () => {
  it("hands the lead to the next online seat, which is not a rejection", async () => {
    const room = await table(FIVE, 2);
    const before = await gameOf(room);
    await vanish(room, 2);
    const game = await gameOf(room);
    expect(game).toEqual({ ...before, leader: 3, step: before.step + 1 });
    expect(await noticesOf(room)).toEqual([{ type: "leader-skipped", name: "Player 2" }]);
    const { live, state } = await room.connections[0].until((message) => message.state.game.leader === 3);
    expect(live.skip.host).toBe((await stored(room)).stepAt + 180 * SECOND);
    expect(state.game.step).toBe(before.step + 1);
  });

  it("passes over several offline seats in a row, wrapping around", async () => {
    const room = await table(FIVE, 4);
    const { step } = await gameOf(room);
    await vanish(room, 4, 5, 1, 2);
    const game = await gameOf(room);
    expect(game).toMatchObject({ leader: 3, step: step + 1, rejects: 0, history: [] });
    expect((await noticesOf(room)).filter(({ type }) => type === "leader-skipped"))
      .toEqual([{ type: "leader-skipped", name: "Player 4" }]);
  });

  it("is skipped as soon as a rejection makes an offline seat the leader", async () => {
    const room = await table(FIVE, 1);
    await propose(room, [1, 3]);
    await vote(room, 2, false);
    await vanish(room, 2);
    for (const seat of [1, 3, 4, 5]) await vote(room, seat, false);
    expect(await gameOf(room)).toMatchObject({ stage: "team", leader: 3, rejects: 1 });
  });

  it("is waited for while only away", async () => {
    const room = await table(FIVE, 2);
    await close(room, 2);
    await backdate(room, room.sessions[1], 110 * SECOND);
    await ring(room);
    expect((await gameOf(room)).leader).toBe(2);
  });
});

describe("an offline voter", () => {
  it("leaves the vote to be settled by those who voted", async () => {
    const room = await table();
    await propose(room, [1, 2]);
    await vote(room, 1, true);
    await vote(room, 2, true);
    await vote(room, 3, false);
    await vanish(room, 4, 5);
    const game = await gameOf(room);
    expect(game).toMatchObject({ stage: "quest", rejects: 0, votes: {} });
    expect(game.history).toEqual([
      { quest: 1, leader: 1, team: [1, 2], votes: { 1: true, 2: true, 3: false }, approved: true },
    ]);
  });

  it("can have voted before going, and still count", async () => {
    const room = await table();
    await propose(room, [1, 2]);
    await vote(room, 4, false);
    await vote(room, 5, false);
    await vanish(room, 4, 5);
    expect((await gameOf(room)).stage).toBe("vote");
    for (const seat of [1, 2, 3]) await vote(room, seat, seat < 3);
    expect((await gameOf(room)).history[0]).toMatchObject({
      votes: { 1: true, 2: true, 3: false, 4: false, 5: false }, approved: false,
    });
  });

  it("is waited for while another who has not voted is only away", async () => {
    const room = await table();
    await propose(room, [1, 2]);
    for (const seat of [1, 2, 3]) await vote(room, seat, true);
    await close(room, 4);
    await vanish(room, 5);
    expect((await gameOf(room)).stage).toBe("vote");
  });

  it("makes a rejection when nobody at all voted", () => {
    const game = {
      step: 2, stage: "vote", roles: FIVE, quest: 1, leader: 1, rejects: 0, team: [1, 2],
      votes: {}, cards: {}, history: [], results: [], assassin: null, ended: null,
    };
    expect(closeVote(game)).toMatchObject({
      stage: "team", step: 3, leader: 2, rejects: 1, team: null,
      history: [{ quest: 1, leader: 1, team: [1, 2], votes: {}, approved: false }],
    });
  });
});

describe("an offline team member", () => {
  it("is played for with a success, whether good or evil", async () => {
    const room = await table();
    await propose(room, [1, 4]);
    for (let seat = 1; seat <= 5; seat += 1) await vote(room, seat, true);
    await vanish(room, 1, 4);
    const game = await gameOf(room);
    expect(game).toMatchObject({ stage: "team", quest: 2, cards: {} });
    expect(game.results).toEqual([{ quest: 1, team: [1, 4], successes: 2, fails: 0, success: true }]);
  });

  it("is played for while the others are still waited for", async () => {
    const room = await table();
    await propose(room, [1, 4]);
    for (let seat = 1; seat <= 5; seat += 1) await vote(room, seat, true);
    await vanish(room, 4);
    expect(await gameOf(room)).toMatchObject({ stage: "quest", cards: { 4: true } });
    await play(room, 1, "quest", { step: (await gameOf(room)).step, success: true });
    expect((await gameOf(room)).results[0].fails).toBe(0);
  });

  it("is played for the moment the absent voters let the team through", async () => {
    const room = await table();
    await propose(room, [4, 5]);
    for (const seat of [1, 2, 3]) await vote(room, seat, true);
    await vanish(room, 4, 5);
    const game = await gameOf(room);
    expect(game).toMatchObject({ stage: "team", quest: 2 });
    expect(game.results[0]).toMatchObject({ team: [4, 5], successes: 2, fails: 0 });
  });
});

// Seats of TEN: 7 Mordred, 8 Morgana, 9 the assassin, 10 Oberon.
describe("an offline assassin", () => {
  it("hands over to Mordred, Morgana and Oberon in that order", async () => {
    const room = await table(TEN);
    await toAssassination(room);
    const { step } = await gameOf(room);
    const { stepAt } = await stored(room);
    expect(await canAssassinate(room)).toEqual([9]);
    for (const [leaving, heir] of [[9, 7], [7, 8], [8, 10]]) {
      await vanish(room, leaving);
      expect(await canAssassinate(room)).toEqual([heir]);
      const value = await stored(room);
      expect(value.game.step).toBe(step);
      expect(value.stepAt).toBe(stepAt);
      expect(value.live.notices).toEqual([]);
    }
  });

  it("hands over at once if already offline when the last quest ends", async () => {
    const room = await table(FIVE);
    await edit(room, (value) => {
      value.game.quest = 3;
      value.game.results = [1, 2].map((quest) => ({ quest, team: [1, 2], successes: 2, fails: 0, success: true }));
    });
    await vanish(room, 5);
    await propose(room, [1, 2]);
    for (let seat = 1; seat <= 4; seat += 1) await vote(room, seat, true);
    await play(room, 1, "quest", { step: (await gameOf(room)).step, success: true });
    await play(room, 2, "quest", { step: (await gameOf(room)).step, success: true });
    expect(await canAssassinate(room)).toEqual([4]);
  });

  it("passes over evil players who are away", async () => {
    const room = await table(TEN);
    await toAssassination(room);
    await close(room, 7);
    await vanish(room, 9);
    expect(await canAssassinate(room)).toEqual([8]);
  });

  it("waits while no evil player is online and one is only away", async () => {
    const room = await table(FIVE);
    await toAssassination(room);
    await close(room, 4);
    await vanish(room, 5);
    await edit(room, (value) => { value.stepAt -= 20 * MINUTE; });
    await ring(room);
    expect(await gameOf(room)).toMatchObject({ stage: "assassin", assassin: 5 });
  });

  // The role that takes over, the seats that have to be gone for it, the seats
  // it knows to be evil (and itself), and the evil seats it may name anyway.
  it.each([
    ["the assassin", [], 9, [7, 8, 9], [10]],
    ["Mordred", [9], 7, [7, 8, 9], [10]],
    ["Morgana", [9, 7], 8, [7, 8, 9], [10]],
    ["Oberon", [9, 7, 8], 10, [10], [7, 8, 9]],
  ])("lets %s name only those not known to be evil", async (_label, gone, taker, refused, missed) => {
    const room = await table(TEN);
    await toAssassination(room);
    if (gone.length) await vanish(room, ...gone);
    for (const target of refused) {
      const response = await attempt(room, taker, "assassinate", { seat: target });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Not a possible target" });
    }
    const { game } = await play(room, taker, "assassinate", { step: (await gameOf(room)).step, seat: missed[0] });
    expect(game.ended).toEqual({ winner: "good", reason: "assassination", target: missed[0] });
  });

  it.each([7, 8, 9])("lets Oberon name seat %i, which misses", async (target) => {
    const room = await table(TEN);
    await toAssassination(room);
    await vanish(room, 9, 7, 8);
    const { game } = await play(room, 10, "assassinate", { step: (await gameOf(room)).step, seat: target });
    expect(game.ended).toEqual({ winner: "good", reason: "assassination", target });
  });

  it("lets whoever takes over still hit Merlin", async () => {
    const room = await table(TEN);
    await toAssassination(room);
    await vanish(room, 9);
    const { game } = await play(room, 7, "assassinate", { step: (await gameOf(room)).step, seat: 1 });
    expect(game.ended).toEqual({ winner: "evil", reason: "assassination", target: 1 });
  });
});

describe("every evil player offline", () => {
  const goodWins = { winner: "good", reason: "assassination", target: null };
  // Seats 4 and 5 are evil. Lets this long pass for them and for the step.
  async function pass(room, ms) {
    for (const seat of [4, 5]) await backdate(room, room.sessions[seat - 1], ms);
    await edit(room, (value) => { value.stepAt -= ms; });
    await ring(room);
  }

  it("gives good the game 5 minutes after the last one turned offline", async () => {
    const room = await table();
    await toAssassination(room);
    await vanish(room, 4, 5);
    await edit(room, (value) => { value.stepAt -= 2 * MINUTE; });
    await pass(room, 4 * MINUTE + 50 * SECOND);
    expect((await gameOf(room)).stage).toBe("assassin");
    await pass(room, 10 * SECOND);
    expect((await gameOf(room)).ended).toEqual(goodWins);
    const { state } = await room.connections[0].until((message) => message.state.game.stage === "over");
    expect(state.game.roles).toEqual(FIVE);
  });

  it("counts from the start of the assassination if that is later", async () => {
    const room = await table();
    await vanish(room, 4, 5);
    for (const seat of [4, 5]) await backdate(room, room.sessions[seat - 1], 30 * MINUTE);
    await toAssassination(room);
    await edit(room, (value) => { value.stepAt -= 5 * MINUTE - 30 * SECOND; });
    await ring(room);
    expect((await gameOf(room)).stage).toBe("assassin");
    const left = (await inRoom(room, (storage) => storage.getAlarm())) - Date.now();
    expect(left).toBeGreaterThan(20 * SECOND);
    expect(left).toBeLessThanOrEqual(30 * SECOND);
    await edit(room, (value) => { value.stepAt -= 30 * SECOND; });
    await ring(room);
    expect((await gameOf(room)).ended).toEqual(goodWins);
  });

  it("is off again once one of them is back", async () => {
    const room = await table();
    await toAssassination(room);
    await vanish(room, 4, 5);
    await enter(room, room.sessions[3]);
    expect(await canAssassinate(room)).toEqual([4]);
    await edit(room, (value) => { value.stepAt -= 20 * MINUTE; });
    await ring(room);
    expect((await gameOf(room)).stage).toBe("assassin");
    expect((await readMe(room, room.sessions[0])).game.ended).toBeNull();
  });
});
