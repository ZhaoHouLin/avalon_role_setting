import { describe, expect, it } from "vitest";
import { getKnowledge } from "../../app/utils/avalon.js";
import { client, current, play, readMe, readyAndStart, send, startedRoom } from "./helpers.js";
import { stored } from "./socket.js";

const transfer = (room, session) => send(room.call, room.code, session, "transfer", {});
const claim = (room, body) => client()(`/api/rooms/${room.code}/claim`, { method: "POST", body: JSON.stringify(body) });

describe("each game has its own id, and the roles' knowledge comes as seats", () => {
  it("gives every seat the same game id, a new one for the next game, and keeps it for a seat that moved to a new phone", async () => {
    const room = await startedRoom(5);
    const ids = new Set();
    for (const session of room.sessions) ids.add((await readMe(room, session)).game.id);
    expect(ids.size).toBe(1);
    const [first] = ids;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    // The game goes on: same id.
    await play(room, 1, "abort", { step: (await current(room)).step });
    await readyAndStart(room);
    const second = (await readMe(room, room.sessions[0])).game.id;
    expect(second).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    // Seat 3 moves to a new phone with a code.
    const { code } = await (await transfer(room, room.sessions[2])).json();
    const moved = await (await claim(room, { code })).json();
    expect(moved.game.id).toBe(second);
  });

  it("tells each role whom it knows by seat, the same after a reload or on a new phone", async () => {
    const room = await startedRoom(7);
    const roles = (await stored(room)).players.map((player, index) => ({ ...player.role, seat: index + 1 }));
    for (const [index, session] of room.sessions.entries()) {
      const { role } = await readMe(room, session);
      expect(role.knows).toEqual(getKnowledge(role.seat, roles).sort((a, b) => a - b));
      expect(role).not.toHaveProperty("hint");
      expect(JSON.stringify(await readMe(room, session))).toBe(JSON.stringify(await readMe(room, session)));
      if (index === 3) {
        const { code } = await (await transfer(room, session)).json();
        const moved = await (await claim(room, { code })).json();
        expect(moved.role.knows).toEqual(role.knows);
        expect(moved.players.map((player) => player.name)).toEqual((await readMe(room, room.sessions[0])).players.map((player) => player.name));
      }
    }
  });
});
