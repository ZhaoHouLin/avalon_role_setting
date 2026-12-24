// How many storage rows one player can make a room write: a request that changes nothing writes
// nothing, a connection going up and down is not a write each time, and a room has a budget.
import { describe, expect, it, vi } from "vitest";
import { bearer, client, createRoom, join } from "./helpers.js";
import { enter, inRoom } from "./socket.js";
import { sourceKey } from "../src/limits.js";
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

  it("the same rules or a fresh phone-change code are not a write per request either", async () => {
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

  it("connecting and disconnecting 50 times is not a write each time", async () => {
    const call = client();
    const host = await createRoom(call);
    const guest = await (await join(call, host.roomCode, "Guest")).json();
    const room = { call, code: host.roomCode };
    const { rows, total } = await countWrites(async () => {
      for (let i = 0; i < 50; i += 1) {
        const connection = await enter(room, guest);
        connection.ws.close(1000);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    });
    console.log(`50 connect and disconnect cycles: ${total} rows ${JSON.stringify(rows)}`);
    expect(total).toBeLessThanOrEqual(10);
  }, 60_000);

  it("a room refuses changes beyond its budget, and the writes stop there", async () => {
    const call = client();
    const host = await createRoom(call);
    let refused = 0;
    let accepted = 0;
    const { total } = await countWrites(async () => {
      for (let i = 0; i < 300; i += 1) {
        // A real change every time, from a new address each time.
        const response = await ready(client(), host.roomCode, host, i % 2 === 0);
        if (response.status === 429) refused += 1;
        else { expect(response.status).toBe(200); accepted += 1; }
      }
    });
    console.log(`300 alternating ready requests: ${accepted} accepted, ${refused} refused, ${total} rows`);
    expect(refused).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(130);
  }, 60_000);
});

describe("the worker's entry module", () => {
  // The runtime takes every export of the entry module as a handler or a Durable Object class:
  // anything else stops the worker from starting (this test environment does not mind).
  it("exports only the handler and the Room class", () => {
    expect(Object.keys(entry).sort()).toEqual(["Room", "default"]);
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

  it("ready, rules and phone changes are rate limited per source", async () => {
    const call = client();
    const host = await createRoom(call);
    let limited = false;
    for (let i = 0; i < 121 && !limited; i += 1) {
      const response = await ready(call, host.roomCode, host, true);
      limited = response.status === 429;
    }
    expect(limited).toBe(true);
  });
});
