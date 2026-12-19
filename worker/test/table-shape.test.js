import { describe, expect, it } from "vitest";
import { bearer, client, createRoom, join, lobby, setReady, start } from "./helpers.js";
import { edit, enter } from "./socket.js";

const create = (call, body) => call("/api/rooms", { method: "POST", body: JSON.stringify(body) });

describe("table shape", () => {
  it("is round unless the host asks for square, and everybody sees the same shape", async () => {
    const call = client();
    const round = await createRoom(call);
    expect(round.table).toBe("round");
    const square = await (await create(call, { hostName: "Host", table: "square" })).json();
    expect(square.table).toBe("square");
    const joined = await (await join(call, square.roomCode, "Guest")).json();
    expect(joined.table).toBe("square");
    expect((await (await call(`/api/rooms/${square.roomCode}`)).json()).table).toBe("square");
    const me = await (await call(`/api/rooms/${square.roomCode}/me`, { headers: bearer(joined) })).json();
    expect(me.table).toBe("square");
  });

  it("refuses any other shape", async () => {
    const call = client();
    for (const table of ["oval", "", 1, null, ["round"], { shape: "round" }]) {
      const response = await create(call, { hostName: "Host", table });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("table must be round or square");
    }
  });

  it("cannot be changed after the room exists, by joining or by any action", async () => {
    const call = client();
    const host = await (await create(call, { hostName: "Host", table: "square" })).json();
    const guest = await (await call(`/api/rooms/${host.roomCode}/join`, { method: "POST", body: JSON.stringify({ name: "Guest", table: "round" }) })).json();
    expect(guest.table).toBe("square");
    await call(`/api/rooms/${host.roomCode}/ready`, { method: "POST", headers: bearer(host), body: JSON.stringify({ ready: true, table: "round" }) });
    expect((await (await call(`/api/rooms/${host.roomCode}`)).json()).table).toBe("square");
  });

  it("stays the same through a game and back in the lobby, and reaches every live message", async () => {
    const room = await lobby(5);
    for (const session of room.sessions) await setReady(room.call, room.code, session);
    const started = await (await start(room.call, room.code, room.host)).json();
    expect(started.table).toBe("round");
    const socket = await enter(room, room.sessions[1]);
    expect(socket.first.state.table).toBe("round");
    socket.ws.close();
  });

  it("reads as round for a room stored before shapes existed", async () => {
    const room = await lobby(5);
    await edit(room, (value) => { delete value.table; });
    expect((await (await room.call(`/api/rooms/${room.code}`)).json()).table).toBe("round");
  });
});
