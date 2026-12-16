import { describe, expect, it } from "vitest";
import { bearer, client, createRoom, join, setReady, start } from "./helpers.js";

describe("room codes in URLs", () => {
  it("accepts a lowercase code for the same room and always answers in uppercase", async () => {
    const call = client();
    const host = await createRoom(call);
    const code = host.roomCode;
    const lower = code.toLowerCase();
    const sessions = [host];
    for (const name of ["B", "C", "D", "E"]) {
      const response = await join(call, lower, name);
      expect(response.status).toBe(201);
      const session = await response.json();
      expect(session.roomCode).toBe(code);
      sessions.push(session);
    }
    for (const session of sessions) {
      const response = await setReady(call, lower, session);
      expect(response.status).toBe(200);
      expect((await response.json()).roomCode).toBe(code);
    }
    const started = await start(call, lower, host);
    expect(started.status).toBe(200);
    expect((await started.json()).roomCode).toBe(code);

    const mine = await call(`/api/rooms/${lower}/me`, { headers: bearer(sessions[1]) });
    expect(mine.status).toBe(200);
    expect((await mine.json()).roomCode).toBe(code);

    const state = await call(`/api/rooms/${lower}`);
    expect(state.status).toBe(200);
    const lowerState = await state.json();
    expect(lowerState).toEqual(await (await call(`/api/rooms/${code}`)).json());
    expect(lowerState.roomCode).toBe(code);
    expect(lowerState.players).toHaveLength(5);
  });
});
