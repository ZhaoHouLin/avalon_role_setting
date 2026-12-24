// Offline is 2 minutes after the last time a seat went away, however often it came back in between:
// gone at 0 s, back at 30 s, gone again at 55 s means offline at 175 s, not 120 s.
import { describe, expect, it } from "vitest";
import { play, propose } from "./helpers.js";
import { backdate, enter, ring, SECOND, stored } from "./socket.js";
import { close, FIVE, gameOf, table, vote } from "./table.js";

const hostSeat = (players) => players.findIndex((player) => player.isHost) + 1;

// The seat goes away, comes back 30 s later and goes away again 25 s after that; it is now the
// moment of that last leaving.
async function flicker(room, seat) {
  const session = room.sessions[seat - 1];
  await close(room, seat);
  await backdate(room, session, 30 * SECOND);
  room.connections[seat - 1] = await enter(room, session);
  await backdate(room, session, 25 * SECOND);
  room.connections[seat - 1].ws.close(1000);
  // The last leaving is stored as now, not as the first one.
  const deadline = Date.now() + 2 * SECOND;
  for (;;) {
    const at = (await stored(room)).live.away[session.playerId];
    if (Date.now() - at < 5 * SECOND) return;
    if (Date.now() >= deadline) throw new Error(`the second leaving was not stored: ${Date.now() - at} ms ago`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// Moves time on for the seat and lets the room look again.
async function later(room, seat, ms) {
  await backdate(room, room.sessions[seat - 1], ms);
  await ring(room);
}

describe("offline after the last leaving", () => {
  it("hands the lead on 120 s after the second leaving, not after the first", async () => {
    const room = await table(FIVE, 2);
    await flicker(room, 2);
    // 64 s after the first leaving's 2 minutes would have run out: still waited for.
    await later(room, 2, 119 * SECOND);
    expect((await gameOf(room)).leader).toBe(2);
    await later(room, 2, 2 * SECOND);
    expect((await gameOf(room)).leader).toBe(3);
  });

  it("moves the host on 120 s after the second leaving", async () => {
    const room = await table(FIVE, 3);
    await flicker(room, 1);
    await later(room, 1, 119 * SECOND);
    expect(hostSeat((await stored(room)).players)).toBe(1);
    await later(room, 1, 2 * SECOND);
    expect(hostSeat((await stored(room)).players)).toBe(2);
  });

  it("plays for a team member 120 s after the second leaving", async () => {
    const room = await table(FIVE, 1);
    await propose(room, [1, 2]);
    for (const seat of [1, 2, 3, 4, 5]) await vote(room, seat, true);
    const { step } = await gameOf(room);
    await play(room, 1, "quest", { step, success: true });
    await flicker(room, 2);
    await later(room, 2, 119 * SECOND);
    expect((await gameOf(room)).stage).toBe("quest");
    await later(room, 2, 2 * SECOND);
    expect((await gameOf(room)).results).toHaveLength(1);
  });

  it("leaves the times for skipping where they were", async () => {
    const room = await table(FIVE, 2);
    const { stepAt } = await stored(room);
    await flicker(room, 2);
    const { live } = await room.connections[0].until((message) => message.live.presence[1] === "away");
    expect(live.skip.host).toBe(stepAt + 180 * SECOND);
    expect(live.skip.anyone).toBe(stepAt + 360 * SECOND);
  });
});
