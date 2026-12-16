import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { client, createRoom, join, setReady } from "./helpers.js";

const names = (count) => Array.from({ length: count }, (_, i) => `Guest ${i + 1}`);

describe("concurrent requests to one room", () => {
  it("keeps all 9 simultaneous joins", async () => {
    const call = client();
    const { roomCode } = await createRoom(call);
    const responses = await Promise.all(names(9).map((name) => join(call, roomCode, name)));
    expect(responses.map((response) => response.status)).toEqual(Array(9).fill(201));
    const state = await (await call(`/api/rooms/${roomCode}`)).json();
    expect(state.players).toHaveLength(10);
    expect(state.players.map((player) => player.name).sort()).toEqual(["Host", ...names(9)].sort());
  });

  it("admits exactly 9 of 15 simultaneous joins", async () => {
    const call = client();
    const { roomCode } = await createRoom(call);
    const responses = await Promise.all(names(15).map((name) => join(call, roomCode, name)));
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(9);
    expect(statuses.filter((status) => status === 409)).toHaveLength(6);
    const state = await (await call(`/api/rooms/${roomCode}`)).json();
    expect(state.players).toHaveLength(10);
  });

  it("keeps all 10 simultaneous ready updates", async () => {
    const call = client();
    const host = await createRoom(call);
    const sessions = [host];
    for (const name of names(9)) sessions.push(await (await join(call, host.roomCode, name)).json());
    const responses = await Promise.all(sessions.map((session) => setReady(call, host.roomCode, session)));
    expect(responses.map((response) => response.status)).toEqual(Array(10).fill(200));
    const state = await (await call(`/api/rooms/${host.roomCode}`)).json();
    expect(state.players.map((player) => player.ready)).toEqual(Array(10).fill(true));
  });

  it("lets only one of two simultaneous creates claim a room code", async () => {
    const stub = env.ROOMS.get(env.ROOMS.idFromName("RACECODE"));
    const create = (hostName) => stub.fetch("https://room.internal/internal/create", {
      method: "POST",
      body: JSON.stringify({ roomCode: "RACECODE", hostName, hostId: hostName, hostToken: hostName }),
    });
    const responses = await Promise.all([create("first"), create("second")]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  });
});
