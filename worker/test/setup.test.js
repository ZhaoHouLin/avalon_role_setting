import { describe, expect, it } from "vitest";
import {
  bearer, client, createRoom, current, join, lobby, play, readMe, readyAndStart, setReady, setRules, start, startedRoom,
} from "./helpers.js";
import { edit } from "./socket.js";

// Written out here rather than taken from the game code.
const DEFAULT_DEAL = {
  5: ["assassin", "loyal", "merlin", "morgana", "percival"],
  6: ["assassin", "loyal", "loyal", "merlin", "morgana", "percival"],
  7: ["assassin", "loyal", "loyal", "merlin", "morgana", "oberon", "percival"],
  8: ["assassin", "loyal", "loyal", "loyal", "merlin", "mordred", "morgana", "percival"],
  9: ["assassin", "loyal", "loyal", "loyal", "loyal", "merlin", "mordred", "morgana", "percival"],
  10: ["assassin", "loyal", "loyal", "loyal", "loyal", "merlin", "mordred", "morgana", "oberon", "percival"],
};
const dealt = async (room) => {
  const ids = [];
  for (const session of room.sessions) ids.push((await readMe(room, session)).role.id);
  return ids;
};

describe("choosing the roles and rules", () => {
  it("starts from today's set for the players there are, and follows them until the host changes it", async () => {
    const room = await lobby(5, null);
    let state = await (await room.call(`/api/rooms/${room.code}`)).json();
    expect(state.rules).toEqual({ roles: ["percival", "morgana"], lady: false, lancelot: 1, custom: { roles: false, lady: false } });
    for (const name of ["F", "G", "H"]) await join(room.call, room.code, name);
    state = await (await room.call(`/api/rooms/${room.code}`)).json();
    expect(state.rules).toEqual({ roles: ["percival", "morgana", "mordred"], lady: true, lancelot: 1, custom: { roles: false, lady: false } });
  });

  it.each([5, 6, 7, 8, 9, 10])("deals today's set to %i players who leave the defaults alone", async (count) => {
    const room = await startedRoom(count, null);
    expect((await dealt(room)).sort()).toEqual(DEFAULT_DEAL[count]);
    expect((await current(room)).setup.lady).toBe(count >= 7);
  });

  it("fills the empty places with loyal servants and minions, who see the other evil players", async () => {
    const room = await startedRoom(5, { roles: [], lady: false, lancelot: 1 });
    const ids = await dealt(room);
    expect([...ids].sort()).toEqual(["assassin", "loyal", "loyal", "merlin", "minion"]);
    const seat = (id) => ids.indexOf(id) + 1;
    const knows = async (id) => (await readMe(room, room.sessions[seat(id) - 1])).role.knows;
    expect(await knows("minion")).toEqual([seat("assassin")]);
    expect(await knows("assassin")).toEqual([seat("minion")]);
    expect(await knows("merlin")).toEqual([seat("assassin"), seat("minion")].sort((a, b) => a - b));
    expect((await readMe(room, room.sessions[seat("minion") - 1])).role.name).toBe("莫德雷德的爪牙");
  });

  it("refuses to start when the evil roles do not fit, and starts once enough players come", async () => {
    const room = await lobby(7, { roles: ["morgana", "mordred", "oberon"], lady: false, lancelot: 1 });
    for (const session of room.sessions) await setReady(room.call, room.code, session);
    const refused = await start(room.call, room.code, room.host);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toBe("The roles do not fit the players");
    expect((await (await room.call(`/api/rooms/${room.code}`)).json()).phase).toBe("lobby");
    for (const name of ["H", "I", "J"]) room.sessions.push(await (await join(room.call, room.code, name)).json());
    await readyAndStart(room);
    expect((await dealt(room)).sort()).toEqual(["assassin", "loyal", "loyal", "loyal", "loyal", "loyal", "merlin", "mordred", "morgana", "oberon"]);
  });

  it("cannot fit all five optional roles, which make five evil players", async () => {
    const room = await lobby(10, { roles: ["percival", "morgana", "mordred", "oberon", "lancelot"], lady: true, lancelot: 1 });
    for (const session of room.sessions) await setReady(room.call, room.code, session);
    expect((await start(room.call, room.code, room.host)).status).toBe(409);
  });

  it("keeps what the host chose for the next game, and lets the host change it in the lobby again", async () => {
    const room = await startedRoom(7, { roles: ["percival", "lancelot"], lady: true, lancelot: 3 });
    await edit(room, (value) => { value.game.stage = "over"; value.game.ended = { winner: "good", reason: "quests", target: null }; });
    const { step } = await current(room);
    await play(room, 1, "rematch", { step });
    const state = await (await room.call(`/api/rooms/${room.code}`)).json();
    expect(state.rules).toEqual({ roles: ["percival", "lancelot"], lady: true, lancelot: 3, custom: { roles: true, lady: true } });
    expect((await setRules(room.call, room.code, room.host, { roles: null, lady: null, lancelot: 2 })).status).toBe(200);
  });

  it("is for the host alone, and only in the lobby", async () => {
    const room = await lobby(5, null);
    const rules = { roles: ["percival"], lady: true, lancelot: 2 };
    const refused = await setRules(room.call, room.code, room.sessions[1], rules);
    expect(refused.status).toBe(403);
    expect((await setRules(room.call, room.code, { token: "0".repeat(64) }, rules)).status).toBe(401);
    const answer = await setRules(room.call, room.code, room.host, rules);
    expect(answer.status).toBe(200);
    expect((await answer.json()).rules).toEqual({ roles: ["percival"], lady: true, lancelot: 2, custom: { roles: true, lady: true } });
    await readyAndStart(room);
    expect((await setRules(room.call, room.code, room.host, rules)).status).toBe(409);
  });

  it("answers 400 to anything but the three choices", async () => {
    const room = await lobby(5, null);
    const bad = [
      [], "x", null, {}, { roles: null, lady: null }, { roles: null, lady: null, lancelot: 1, extra: 1 },
      { roles: "percival", lady: null, lancelot: 1 }, { roles: ["merlin"], lady: null, lancelot: 1 },
      { roles: ["assassin"], lady: null, lancelot: 1 }, { roles: ["percival", "percival"], lady: null, lancelot: 1 },
      { roles: ["percival", "morgana", "mordred", "oberon", "lancelot", "percival"], lady: null, lancelot: 1 },
      { roles: [null], lady: null, lancelot: 1 }, { roles: null, lady: "yes", lancelot: 1 }, { roles: null, lady: 1, lancelot: 1 },
      { roles: null, lady: null, lancelot: 4 }, { roles: null, lady: null, lancelot: "1" }, { roles: null, lady: null, lancelot: null },
    ];
    for (const body of bad) {
      const response = await setRules(room.call, room.code, room.host, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    const garbled = await room.call(`/api/rooms/${room.code}/rules`, { method: "POST", headers: bearer(room.host), body: "{" });
    expect(garbled.status).toBe(400);
    const huge = await room.call(`/api/rooms/${room.code}/rules`, {
      method: "POST", headers: bearer(room.host), body: JSON.stringify({ roles: null, lady: null, lancelot: 1, pad: "x".repeat(5000) }),
    });
    expect(huge.status).toBe(413);
    const state = await (await room.call(`/api/rooms/${room.code}`)).json();
    expect(state.rules.custom).toEqual({ roles: false, lady: false });
  });

  it("answers 404 for a room that does not exist", async () => {
    const call = client();
    const host = await createRoom(call);
    const response = await setRules(call, "ABCDEFGH", host, { roles: null, lady: null, lancelot: 1 });
    expect(response.status).toBe(404);
  });

  it("shows every phone the same rules and the same list of roles in the game", async () => {
    const room = await startedRoom(8, { roles: ["percival", "mordred", "lancelot"], lady: true, lancelot: 2 });
    const views = [];
    for (const session of room.sessions) views.push(await readMe(room, session));
    for (const view of views) {
      expect(view.rules).toEqual(views[0].rules);
      expect(view.game.setup).toEqual({
        roles: ["merlin", "percival", "loyal", "loyal", "mordred", "assassin", "lancelot-good", "lancelot-evil"], lady: true, lancelot: 2,
      });
    }
  });
});
