import { describe, expect, it } from "vitest";
import { join, lobby, readMe, setReady, startedRoom } from "./helpers.js";
import {
  backdate, connect, edit, enter, enterAll, HOUR, inRoom, MINUTE, ring, SECOND, stored,
} from "./socket.js";

const presenceIs = (...expected) => ({ live }) => JSON.stringify(live.presence) === JSON.stringify(expected);
const hostSeat = (players) => players.findIndex((player) => player.isHost) + 1;
const alarmOf = (room) => inRoom(room, (storage) => storage.getAlarm());

// Waits for the room to have stored something that a socket event leads to.
async function eventually(room, accepts) {
  const deadline = Date.now() + 2 * SECOND;
  for (;;) {
    const value = await stored(room);
    if (accepts(value)) return value;
    if (Date.now() >= deadline) throw new Error("The room never got there");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function close(room, connections, ...seats) {
  for (const seat of seats) connections[seat - 1].ws.close(1000);
  await eventually(room, ({ live }) => seats.every((seat) => live.away[room.sessions[seat - 1].playerId]));
}

async function table(count) {
  const room = await lobby(count);
  return { room, connections: await enterAll(room) };
}

// The alarm must be the given time from now, give or take the length of the test itself.
async function expectAlarmIn(room, duration) {
  const left = (await alarmOf(room)) - Date.now();
  expect(left).toBeGreaterThan(duration - 10 * SECOND);
  expect(left).toBeLessThanOrEqual(duration + SECOND);
}

describe("presence", () => {
  it("is away once the last connection closes, and offline 2 minutes later", async () => {
    const { room, connections } = await table(3);
    await close(room, connections, 3);
    await connections[0].until(presenceIs("online", "online", "away"));
    await backdate(room, room.sessions[2], 119 * SECOND);
    await ring(room);
    await connections[0].until(presenceIs("online", "online", "away"));
    await backdate(room, room.sessions[2], SECOND);
    expect(await ring(room)).toBe(true);
    await connections[0].until(presenceIs("online", "online", "offline"));
  });

  it("stays online while one of two connections is open", async () => {
    const { room, connections } = await table(2);
    const awayBefore = (await stored(room)).live.away[room.sessions[1].playerId];
    const second = await enter(room, room.sessions[1]);
    second.ws.close(1000);
    await connections[0].next();
    await connections[0].next();
    const { live } = await connections[0].next();
    expect(live.presence).toEqual(["online", "online"]);
    // Closing one of two connections does not mark the seat as gone.
    expect((await stored(room)).live.away[room.sessions[1].playerId]).toBe(awayBefore);
  });

  it("notices a connection that went silent without closing", async () => {
    const { room, connections } = await table(3);
    await backdate(room, room.sessions[2], 61 * SECOND);
    await ring(room);
    await connections[0].until(presenceIs("online", "online", "away"));
    await backdate(room, room.sessions[2], 59 * SECOND);
    await ring(room);
    await connections[0].until(presenceIs("online", "online", "offline"));
  });

  it("counts a ping as being there", async () => {
    const { room, connections } = await table(2);
    await connections[0].next();
    await backdate(room, room.sessions[1], 5 * MINUTE);
    await ring(room);
    expect((await connections[0].next()).live.presence).toEqual(["online", "offline"]);
    connections[1].send("ping");
    await connections[1].until((message) => message === "pong");
    await ring(room);
    expect((await connections[0].next()).live.presence).toEqual(["online", "online"]);
  });

  it("starts everybody else's 2 minutes again when the first one comes back", async () => {
    const { room, connections } = await table(3);
    await close(room, connections, 1, 2, 3);
    for (const session of room.sessions) await backdate(room, session, 10 * MINUTE);
    const before = Date.now();
    const back = await enter(room, room.sessions[1]);
    expect(back.first.live.presence).toEqual(["away", "online", "away"]);
    expect(hostSeat(back.first.state.players)).toBe(1);
    const { away } = (await stored(room)).live;
    for (const seat of [1, 3]) expect(away[room.sessions[seat - 1].playerId]).toBeGreaterThanOrEqual(before);
  });

  it("also starts again for connections that had only gone silent", async () => {
    const { room } = await table(3);
    for (const session of room.sessions) await backdate(room, session, 10 * MINUTE);
    const back = await enter(room, room.sessions[1]);
    expect(back.first.live.presence).toEqual(["away", "online", "away"]);
  });

  it("counts a newcomer as away from the moment of joining", async () => {
    const { room, connections } = await table(2);
    expect((await join(room.call, room.code, "Late")).status).toBe(201);
    await connections[0].until(presenceIs("online", "online", "away"));
  });

  it("counts an HTTP action of an unconnected player as being there a moment ago", async () => {
    const { room, connections } = await table(3);
    await close(room, connections, 3);
    await backdate(room, room.sessions[2], 3 * MINUTE);
    await ring(room);
    await connections[0].until(presenceIs("online", "online", "offline"));
    expect((await setReady(room.call, room.code, room.sessions[2])).status).toBe(200);
    await connections[0].until(presenceIs("online", "online", "away"));
  });
});

describe("handing over the host", () => {
  it("does not happen when the host is back within 2 minutes", async () => {
    const { room, connections } = await table(3);
    await close(room, connections, 1);
    await backdate(room, room.sessions[0], 110 * SECOND);
    await ring(room);
    const back = await enter(room, room.sessions[0]);
    expect(hostSeat(back.first.state.players)).toBe(1);
    expect(back.first.live.notices).toEqual([]);
  });

  it("goes to the next online seat and stays there", async () => {
    const { room, connections } = await table(4);
    await close(room, connections, 2);
    await close(room, connections, 1);
    await backdate(room, room.sessions[0], 2 * MINUTE);
    const before = Date.now();
    await ring(room);
    const { state, live } = await connections[2].until((message) => hostSeat(message.state.players) === 3);
    expect(live.notices).toEqual([{ at: expect.any(Number), type: "host-changed", name: "Player 3" }]);
    expect(live.notices[0].at).toBeGreaterThanOrEqual(before);
    expect(state.players.map((player) => player.isHost)).toEqual([false, false, true, false]);
    const back = await enter(room, room.sessions[0]);
    expect(hostSeat(back.first.state.players)).toBe(3);
    expect(await readMe(room, room.sessions[0])).toEqual(back.first.state);
  });

  it("wraps around to the first seat, during a game too", async () => {
    const room = await startedRoom(5);
    await edit(room, (value) => {
      value.players.forEach((player, index) => { player.isHost = index === 4; });
    });
    const connections = await enterAll(room);
    await close(room, connections, 5);
    await backdate(room, room.sessions[4], 2 * MINUTE);
    await ring(room);
    await connections[0].until((message) => hostSeat(message.state.players) === 1);
  });

  it("keeps only the 20 newest notices", async () => {
    const { room, connections } = await table(2);
    await edit(room, (value) => {
      value.live.notices = Array.from({ length: 20 }, (_, i) => ({ at: i, type: "left", name: `${i}` }));
    });
    await close(room, connections, 1);
    await backdate(room, room.sessions[0], 2 * MINUTE);
    await ring(room);
    const { live } = await connections[1].until((message) => hostSeat(message.state.players) === 2);
    expect(live.notices).toHaveLength(20);
    expect(live.notices[0].name).toBe("1");
    expect(live.notices[19]).toMatchObject({ type: "host-changed", name: "Player 2" });
  });
});

describe("the alarm", () => {
  it("checks within 2 minutes while someone is online, without deleting the room", async () => {
    const { room } = await table(2);
    await expectAlarmIn(room, 2 * MINUTE);
    expect(await ring(room)).toBe(true);
    expect((await room.call(`/api/rooms/${room.code}`)).status).toBe(200);
    await expectAlarmIn(room, 2 * MINUTE);
  });

  it("is set for the moment a seat turns offline", async () => {
    const { room, connections } = await table(3);
    await close(room, connections, 3);
    await backdate(room, room.sessions[2], 90 * SECOND);
    await ring(room);
    await expectAlarmIn(room, 30 * SECOND);
  });

  it("is not moved later once set", async () => {
    const { room } = await table(2);
    const first = await alarmOf(room);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await setReady(room.call, room.code, room.host);
    expect(await alarmOf(room)).toBe(first);
  });

  it("goes back to forgetting the room when nobody is online", async () => {
    const { room, connections } = await table(3);
    await close(room, connections, 1, 2, 3);
    // The look-again alarm already set is left to ring (so that a connection going up and down
    // does not move it each time); when it rings with nobody online, the room is set to be forgotten.
    expect(await ring(room)).toBe(true);
    await expectAlarmIn(room, 6 * HOUR);
    for (const session of room.sessions) await backdate(room, session, 10 * MINUTE);
    // Nothing is handled while nobody is there to see it.
    expect((await setReady(room.call, room.code, room.sessions[1])).status).toBe(200);
    const value = await stored(room);
    expect(hostSeat(value.players)).toBe(1);
    expect(value.live.notices).toEqual([]);
    await expectAlarmIn(room, 6 * HOUR);
    expect(await ring(room)).toBe(true);
    expect((await room.call(`/api/rooms/${room.code}`)).status).toBe(404);
  });

  it("handles nothing and stops checking when every connection has gone silent", async () => {
    const { room } = await table(3);
    for (const session of room.sessions) await backdate(room, session, 10 * MINUTE);
    await ring(room);
    expect(hostSeat((await stored(room)).players)).toBe(1);
    await expectAlarmIn(room, 6 * HOUR);
  });

  it("does not let connecting, pinging or closing keep the room longer", async () => {
    const { room, connections } = await table(2);
    await edit(room, (value) => { value.live.expireAt -= HOUR; });
    const { expireAt } = (await stored(room)).live;
    await enter(room, room.sessions[1]);
    connections[0].send("ping");
    await ring(room);
    await close(room, connections, 1);
    expect((await stored(room)).live.expireAt).toBe(expireAt);
    await setReady(room.call, room.code, room.sessions[1]);
    expect((await stored(room)).live.expireAt - Date.now()).toBeGreaterThan(6 * HOUR - 10 * SECOND);
  });

  it("closes every connection with 4404 when the room has expired", async () => {
    const { room, connections } = await table(2);
    const silent = await connect(room);
    await edit(room, (value) => { value.live.expireAt = Date.now() - 1; });
    await ring(room);
    for (const connection of [...connections, silent]) expect(await connection.closed).toBe(4404);
    expect((await room.call(`/api/rooms/${room.code}`)).status).toBe(404);
  });
});
