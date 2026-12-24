// How many storage rows one player can make a room write: a request that changes nothing writes
// nothing, a seat that keeps coming and going is turned away for a while, every seat has its own
// allowance of lobby changes (so one player cannot use up anybody else's), and a room has a cap.
import { describe, expect, it, vi } from "vitest";
import { bearer, client, createRoom, join, lobby, send } from "./helpers.js";
import { connect, edit, inRoom, stored } from "./socket.js";
import { table } from "./table.js";
import { JOINS, RECONNECTS, ROOM_WRITE_CAP, SEAT_CHANGES, sourceKey } from "../src/limits.js";
import * as entry from "../src/index.js";

// Counts every storage write (put, setAlarm, delete, deleteAll) while `run` runs.
async function countWrites(run) {
  const rows = { put: 0, setAlarm: 0, delete: 0, deleteAll: 0 };
  const spies = [];
  await inRoom({ code: "ABCDEFGH" }, (storage) => {
    const prototype = Object.getPrototypeOf(storage);
    for (const method of Object.keys(rows)) {
      const original = prototype[method];
      spies.push(vi.spyOn(prototype, method).mockImplementation(function counted(...args) {
        rows[method] += 1;
        return original.apply(this, args);
      }));
    }
  });
  try {
    const result = await run();
    return { rows, total: Object.values(rows).reduce((sum, n) => sum + n, 0), result };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}


const ready = (call, code, session, value) => call(`/api/rooms/${code}/ready`, {
  method: "POST", headers: bearer(session), body: JSON.stringify({ ready: value }),
});
const transfer = (call, code, session) => call(`/api/rooms/${code}/transfer`, { method: "POST", headers: bearer(session), body: "{}" });

// Sends phone-change codes for one seat, each from a new address, until the seat's own allowance runs out.
async function useUpSeat(room, session) {
  for (let i = 0; i < SEAT_CHANGES.burst + 10; i += 1) {
    const response = await transfer(client(), room.code, session);
    if (response.status === 429) return response.json();
    expect(response.status).toBe(200);
  }
  throw new Error("the seat's allowance never ran out");
}

describe("writes a single player can cause", () => {
  it("sending the same ready 100 times writes once", async () => {
    const call = client();
    const host = await createRoom(call);
    // Every request from its own address: this measures the room, not the rate limit.
    const { rows, total } = await countWrites(async () => {
      for (let i = 0; i < 100; i += 1) expect((await ready(client(), host.roomCode, host, true)).status).toBe(200);
    });
    console.log(`100 identical ready requests: ${total} rows ${JSON.stringify(rows)}`);
    expect(total).toBeLessThanOrEqual(2);
  });

  it("sending the same rules 50 times writes once", async () => {
    const call = client();
    const host = await createRoom(call);
    const rules = { roles: null, lady: false, lancelot: 1 };
    const { total } = await countWrites(async () => {
      for (let i = 0; i < 50; i += 1) {
        const response = await client()(`/api/rooms/${host.roomCode}/rules`, { method: "POST", headers: bearer(host), body: JSON.stringify(rules) });
        expect(response.status).toBe(200);
      }
    });
    console.log(`50 identical rules requests: ${total} rows`);
    expect(total).toBeLessThanOrEqual(2);
  });

  it("a seat coming and going 50 times writes each leaving, until it is turned away for a while", async () => {
    const call = client();
    const host = await createRoom(call);
    const guest = await (await join(call, host.roomCode, "Guest")).json();
    const room = { call, code: host.roomCode };
    let refused = 0;
    const { rows, total } = await countWrites(async () => {
      for (let i = 0; i < 50; i += 1) {
        const connection = await connect(room);
        connection.send({ type: "hello", token: guest.token });
        const first = await Promise.race([connection.next().then(() => "state"), connection.closed]);
        if (first === 4429) { refused += 1; continue; }
        expect(first).toBe("state");
        connection.ws.close(1000);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    });
    console.log(`50 connect and disconnect cycles: ${50 - refused} let in, ${refused} turned away, ${total} rows ${JSON.stringify(rows)}`);
    expect(refused).toBe(50 - RECONNECTS.burst);
    // One write for each leaving that was let in, and a few for the alarm and the first hello.
    expect(total).toBeLessThanOrEqual(RECONNECTS.burst + 5);
  }, 60_000);

  it("one seat cannot use up another seat's lobby changes", async () => {
    const room = await lobby(5);
    const [, second, third, fourth] = room.sessions;
    const refusal = await useUpSeat(room, second);
    expect(refusal).toEqual({ error: "Too many changes from this seat" });
    expect((await ready(client(), room.code, second, true)).status).toBe(429);
    // Everybody else goes on as usual, and the one who used up their own may still leave.
    expect((await ready(client(), room.code, third, true)).status).toBe(200);
    expect((await transfer(client(), room.code, third)).status).toBe(200);
    expect((await send(client(), room.code, fourth, "leave", {})).status).toBe(200);
    expect((await send(client(), room.code, second, "leave", {})).status).toBe(200);
  }, 60_000);

  it("in a game, leaving and approving somebody's return are never held up by another seat", async () => {
    const room = await table();
    await useUpSeat(room, room.sessions[1]);
    expect((await send(client(), room.code, room.sessions[2], "leave", {})).status).toBe(200);
    const asked = await client()(`/api/rooms/${room.code}/claim`, { method: "POST", body: JSON.stringify({ playerId: room.sessions[2].playerId }) });
    expect(asked.status).toBe(202);
    const { claim } = await asked.json();
    for (const seat of [4, 5]) {
      expect((await send(client(), room.code, room.sessions[seat - 1], "claim/approve", { claim })).status).toBe(200);
    }
  }, 60_000);

  it("leaving a game twice writes once", async () => {
    const room = await table();
    expect((await send(client(), room.code, room.sessions[2], "leave", {})).status).toBe(200);
    const { total } = await countWrites(async () => {
      for (let i = 0; i < 20; i += 1) expect((await send(client(), room.code, room.sessions[2], "leave", {})).status).toBe(200);
    });
    expect(total).toBe(0);
  });

  it("a leaving that cannot be stored keeps the seat's connection open", async () => {
    const room = await table();
    let fail = false;
    const spies = [];
    await inRoom(room, (storage) => {
      const prototype = Object.getPrototypeOf(storage);
      const original = prototype.put;
      spies.push(vi.spyOn(prototype, "put").mockImplementation(function put(...args) {
        if (fail) { fail = false; throw new Error("storage refused"); }
        return original.apply(this, args);
      }));
    });
    let closedCode = null;
    room.connections[2].closed.then((code) => { closedCode = code; });
    try {
      fail = true;
      expect((await send(client(), room.code, room.sessions[2], "leave", {})).status).toBe(500);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(closedCode).toBe(null);
    expect((await stored(room)).live.left ?? {}).not.toHaveProperty(room.sessions[2].playerId);
    // Tried again, it goes through and closes the connection.
    expect((await send(client(), room.code, room.sessions[2], "leave", {})).status).toBe(200);
    expect(await room.connections[2].closed).toBe(4000);
  });

  it("joining draws on the room's own allowance of joins", async () => {
    const call = client();
    const host = await createRoom(call);
    let refused = null;
    // Join and leave again and again, each from a new address.
    for (let i = 0; i < JOINS.burst + 5 && !refused; i += 1) {
      const response = await join(client(), host.roomCode, `P${i}`);
      if (response.status === 429) { refused = await response.json(); break; }
      expect(response.status).toBe(201);
      expect((await send(client(), host.roomCode, await response.json(), "leave", {})).status).toBe(200);
    }
    expect(refused).toEqual({ error: "Too many joins in this room" });
    // Those in the room are not held up by it.
    expect((await ready(client(), host.roomCode, host, true)).status).toBe(200);
  }, 60_000);

  it("a room that has written all it may takes no more changes, game actions included", async () => {
    const room = await table();
    await edit(room, (value) => { value.writes = ROOM_WRITE_CAP; });
    const { step, leader } = (await stored(room)).game;
    const response = await send(client(), room.code, room.sessions[leader - 1], "team", { step, seats: [1, 2] });
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "This room has made all the changes it can" });
    // Leaving still works.
    expect((await send(client(), room.code, room.sessions[2], "leave", {})).status).toBe(200);
  });
});

describe("the worker's entry module", () => {
  // The runtime takes every export of the entry module as a handler or a Durable Object class:
  // anything else stops the worker from starting (this test environment does not mind).
  it("exports only the handler and the two Durable Object classes", () => {
    expect(Object.keys(entry).sort()).toEqual(["Limiter", "Room", "default"]);
  });
});

describe("rate limit keys", () => {
  it("writes every form of one /64 the same way", () => {
    for (const address of ["2001:db8:1:2::1", "2001:0db8:0001:0002:ffff:ffff:ffff:ffff", "2001:DB8:1:2:0:0:0:9"]) {
      expect(sourceKey(address)).toBe("2001:db8:1:2::/64");
    }
    expect(sourceKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(sourceKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(sourceKey("203.0.113.7")).toBe("203.0.113.7");
    expect(sourceKey("")).toBe("unknown");
  });

  const create = (call) => call("/api/rooms", { method: "POST", body: JSON.stringify({ hostName: "Host" }) });

  it("addresses in one IPv6 /64 share one count", async () => {
    const prefix = `2001:db8:${(Math.random() * 0xffff) | 0}:${(Math.random() * 0xffff) | 0}`;
    const statuses = [];
    for (let i = 0; i < 25; i += 1) {
      const response = await create(client(`${prefix}::${(i + 1).toString(16)}`));
      statuses.push(response.status);
      if (response.status === 429) break;
    }
    expect(statuses).toContain(429);
    // Another /64 has its own count.
    expect((await create(client(`2001:db8:ffff:${(Math.random() * 0xffff) | 0}::1`))).status).toBe(201);
  });

  it("an IPv4 address is still its own key", async () => {
    expect((await create(client("10.9.8.7"))).status).toBe(201);
    expect((await create(client("10.9.8.6"))).status).toBe(201);
  });

  it("ready is rate limited per source", async () => {
    const call = client();
    const host = await createRoom(call);
    let response;
    for (let i = 0; i < 121; i += 1) {
      response = await ready(call, host.roomCode, host, true);
      if (response.status === 429) break;
    }
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Too many requests" });
  });

  it("rules are rate limited per source", async () => {
    const call = client();
    const host = await createRoom(call);
    const rules = { roles: null, lady: false, lancelot: 1 };
    let response;
    // The same rules every time: no seat allowance is used, so a 429 here is the rate limit.
    for (let i = 0; i < 121; i += 1) {
      response = await call(`/api/rooms/${host.roomCode}/rules`, { method: "POST", headers: bearer(host), body: JSON.stringify(rules) });
      if (response.status === 429) break;
    }
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Too many requests" });
  });

  it("phone-change codes are rate limited per source", async () => {
    const call = client();
    const room = await lobby(5);
    let response;
    // Spread over five seats, so that no seat's own allowance runs out first.
    for (let i = 0; i < 121; i += 1) {
      response = await transfer(call, room.code, room.sessions[i % 5]);
      if (response.status === 429) break;
    }
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Too many requests" });
  });
});

// Card 522: whatever one player causes is charged to their own seat or source.
describe("one player's writes are charged to that player", () => {
  it("coming back and leaving a game 300 times is held to the seat's reconnections", async () => {
    const room = await table();
    const leaver = room.sessions[2];
    let letIn = 0;
    const { rows, total } = await countWrites(async () => {
      for (let i = 0; i < 300; i += 1) {
        const connection = await connect(room);
        connection.send({ type: "hello", token: leaver.token });
        const first = await Promise.race([connection.next().then(() => "state"), connection.closed]);
        if (first !== "state") continue;
        letIn += 1;
        // Each round from a new address: this measures the seat, not the rate limit.
        expect((await send(client(), room.code, leaver, "leave", {})).status).toBe(200);
      }
    });
    console.log(`300 rounds of hello and leave: ${letIn} let in, ${total} rows ${JSON.stringify(rows)}`);
    expect(letIn).toBeLessThanOrEqual(RECONNECTS.burst + 1);
    expect(total).toBeLessThanOrEqual(2 * RECONNECTS.burst + 10);
    expect((await stored(room)).writes).toBeLessThan(ROOM_WRITE_CAP / 50);
    // Everybody else plays on.
    const { step, leader } = (await stored(room)).game;
    expect((await send(client(), room.code, room.sessions[leader - 1], "team", { step, seats: [1, 2] })).status).toBe(200);
    expect((await send(client(), room.code, room.sessions[0], "vote", { step: step + 1, approve: true })).status).toBe(200);
    const again = await connect(room);
    again.send({ type: "hello", token: room.sessions[3].token });
    expect((await again.next()).type).toBe("state");
  }, 120_000);

  it("leave is rate limited per source", async () => {
    const room = await table();
    const call = client();
    let response;
    for (let i = 0; i < 121; i += 1) {
      response = await send(call, room.code, room.sessions[2], "leave", {});
      if (response.status === 429) break;
    }
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Too many requests" });
  });

  it("a seat without a live connection, in a room somebody has connected to, writes the same ready once", async () => {
    const room = await table();
    // Seat 3 has no connection now; the room knows about presence.
    room.connections[2].ws.close(1000);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await edit(room, (value) => { value.phase = "lobby"; delete value.game; for (const p of value.players) p.ready = false; });
    const { total } = await countWrites(async () => {
      for (let i = 0; i < 100; i += 1) expect((await ready(client(), room.code, room.sessions[2], true)).status).toBe(200);
    });
    console.log(`100 identical ready requests from a seat with no connection: ${total} rows`);
    expect(total).toBeLessThanOrEqual(2);
  });

  it("leaving the lobby and joining again from the same source keeps what the seat had used up", async () => {
    const ip = "10.77.0.1";
    const room = await lobby(4);
    const first = await (await join(client(ip), room.code, "Comer")).json();
    await useUpSeat(room, first);
    expect((await send(client(), room.code, first, "leave", {})).status).toBe(200);
    const again = await (await join(client(ip), room.code, "Comer again")).json();
    const response = await transfer(client(), room.code, again);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Too many changes from this seat" });
    // Somebody joining from elsewhere starts afresh.
    const other = await (await join(client("10.77.0.2"), room.code, "Other")).json();
    expect((await transfer(client(), room.code, other)).status).toBe(200);
  }, 60_000);
});
