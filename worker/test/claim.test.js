import { describe, expect, it } from "vitest";
import { client, lobby, readMe, send, setReady } from "./helpers.js";
import { backdate, edit, enter, HOUR, inRoom, MINUTE, ring, stored } from "./socket.js";
import { close, table, vanish } from "./table.js";

const ask = (room, body, headers = {}) => client()(`/api/rooms/${room.code}/claim`, {
  method: "POST", headers, body: JSON.stringify(body),
});
const approve = (room, seat, claim) => send(room.call, room.code, room.sessions[seat - 1], "claim/approve", { claim });
const askFor = (room, seat) => ask(room, { playerId: room.sessions[seat - 1].playerId });

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

async function claimOn(room, seat) {
  const response = await askFor(room, seat);
  expect(response.status).toBe(202);
  return response.json();
}

const poll = (room, { claim, key }) => ask(room, { claim, key });

async function approveBy(room, claim, ...seats) {
  for (const seat of seats) expect((await approve(room, seat, claim.claim)).status).toBe(200);
}

const claimsIn = async (room) => (await stored(room)).live.claims ?? {};
const lapse = (room) => edit(room, (value) => {
  for (const claim of Object.values(value.live.claims)) claim.until -= 2 * MINUTE;
});

// A game with everybody connected except seat 3, which has been gone for 2 minutes.
async function withoutSeat3() {
  const room = await table();
  await vanish(room, 3);
  return room;
}

describe("claiming an empty seat", () => {
  it("is only for a seat that is offline", async () => {
    const room = await table();
    await expectError(await askFor(room, 3), 409, "Player is not offline");
    await close(room, 3);
    await expectError(await askFor(room, 3), 409, "Player is not offline");
    await backdate(room, room.sessions[2], 2 * MINUTE);
    expect((await askFor(room, 3)).status).toBe(202);
  });

  it("is open at once for a player who pressed leave", async () => {
    const room = await table();
    expect((await send(room.call, room.code, room.sessions[2], "leave", {})).status).toBe(200);
    expect((await askFor(room, 3)).status).toBe(202);
  });

  it("is refused where nothing is known about who is there", async () => {
    const room = await lobby(3);
    await expectError(await askFor(room, 3), 409, "Player is not offline");
    expect(await stored(room)).not.toHaveProperty("live");
  });

  it("gives the requester a key and a number to read out", async () => {
    const room = await withoutSeat3();
    const before = Date.now();
    const body = await claimOn(room, 3);
    expect(Object.keys(body).sort()).toEqual(["approvals", "check", "claim", "expiresAt", "key", "needed"]);
    expect(body).toMatchObject({ approvals: 0, needed: 2 });
    expect(body.key).toMatch(/^[0-9a-f]{64}$/);
    expect(body.check).toMatch(/^[0-9]{4}$/);
    expect(body.claim).not.toBe(body.key);
    expect(body.expiresAt).toBeGreaterThanOrEqual(before + 120_000);
    expect(body.expiresAt).toBeLessThanOrEqual(Date.now() + 120_000);
  });

  it("checks the request, the seat and whether somebody asked already", async () => {
    const room = await withoutSeat3();
    await expectError(await ask(room, { playerId: 3 }), 400, "playerId must be a string");
    await expectError(await ask(room, { playerId: "nobody" }), 404, "No such player");
    await expectError(
      await ask(room, { playerId: room.sessions[2].playerId }, { Authorization: `Bearer ${room.sessions[0].token}` }),
      409, "You already have a seat",
    );
    await claimOn(room, 3);
    await expectError(await askFor(room, 3), 409, "Somebody is already claiming this seat");
    await lapse(room);
    expect((await askFor(room, 3)).status).toBe(202);
    expect(Object.keys(await claimsIn(room))).toEqual([room.sessions[2].playerId]);
  });

  it("is shown to everybody online, without the key, as it gathers approvals", async () => {
    const room = await withoutSeat3();
    const watcher = room.connections[0];
    const claim = await claimOn(room, 3);
    const shown = { id: claim.claim, name: "Player 3", check: claim.check, approvals: [], until: claim.expiresAt };
    expect((await watcher.until((message) => message.live.claims.length)).live.claims).toEqual([shown]);
    await approveBy(room, claim, 2);
    expect((await watcher.next()).live.claims).toEqual([{ ...shown, approvals: ["Player 2"] }]);
    await lapse(room);
    await ring(room);
    expect((await watcher.next()).live.claims).toEqual([]);
    expect((await stored(room)).live).not.toHaveProperty("claims");
    expect(JSON.stringify(watcher.inbox)).not.toContain(claim.key);
  });

  it("does not keep the room, but approving does", async () => {
    const room = await withoutSeat3();
    await edit(room, (value) => { value.live.expireAt -= HOUR; });
    const expireAt = async () => (await stored(room)).live.expireAt;
    const before = await expireAt();
    const claim = await claimOn(room, 3);
    expect((await poll(room, claim)).status).toBe(202);
    expect(await expireAt()).toBe(before);
    await approveBy(room, claim, 1);
    expect(await expireAt()).toBeGreaterThan(before + HOUR / 2);
  });
});

describe("approving a claim", () => {
  it("answers like /me and counts each player once", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room, 3);
    for (let i = 0; i < 2; i += 1) {
      const response = await approve(room, 1, claim.claim);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(await readMe(room, room.sessions[0]));
    }
    const pending = await poll(room, claim);
    expect(pending.status).toBe(202);
    expect(await pending.json()).toEqual({ approvals: 1, needed: 2, expiresAt: claim.expiresAt });
  });

  it("checks the session, the claim, the seat and the connection", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room, 3);
    await expectError(await approve({ ...room, sessions: [{ token: "x" }] }, 1, claim.claim), 401, "Invalid session");
    await expectError(await approve(room, 1, 7), 400, "claim must be a string");
    await expectError(await approve(room, 1, "nothing"), 404, "No such claim");
    await expectError(await approve(room, 3, claim.claim), 403, "You cannot approve your own seat");
    await close(room, 2);
    await expectError(await approve(room, 2, claim.claim), 409, "Only a connected player can approve");
    await lapse(room);
    await expectError(await approve(room, 1, claim.claim), 404, "No such claim");
  });
});

describe("collecting the seat", () => {
  it("hands over after two approvals, with a session made only then", async () => {
    const room = await withoutSeat3();
    const before = await readMe(room, room.sessions[2]);
    const claim = await claimOn(room, 3);
    await approveBy(room, claim, 2, 1);
    expect((await stored(room)).players[2].token).toBe(room.sessions[2].token);

    const response = await poll(room, claim);
    expect(response.status).toBe(200);
    const { token, ...me } = await response.json();
    // readMe above was not an action, so the claim survived it.
    expect(me).toEqual(before);
    expect(token).not.toBe(room.sessions[2].token);
    expect(await readMe(room, { token })).toEqual(before);
    await expectError(await poll(room, claim), 403, "Invalid claim");

    const { live } = await room.connections[0].until((message) => message.live.notices.length);
    expect(live.notices).toEqual([
      { at: expect.any(Number), type: "seat-moved", name: "Player 3", by: ["Player 2", "Host"] },
    ]);
    expect(live.claims).toEqual([]);
    expect(live.presence[2]).toBe("away");
  });

  it("answers the same 403 to a wrong key, another claim's key and an expired claim", async () => {
    const room = await table();
    await vanish(room, 3, 4);
    const first = await claimOn(room, 3);
    const second = await claimOn(room, 4);
    await approveBy(room, first, 1, 2);
    for (const body of [
      { claim: first.claim, key: "0".repeat(64) }, { claim: first.claim, key: second.key },
      { claim: "nothing", key: first.key }, { claim: first.claim }, { key: first.key },
    ]) {
      await expectError(await ask(room, body), 403, "Invalid claim");
    }
    await lapse(room);
    await expectError(await poll(room, first), 403, "Invalid claim");
    expect((await stored(room)).players[2].token).toBe(room.sessions[2].token);
  });

  it("refuses when somebody is at the seat again, however they got there", async () => {
    const room = await table();
    await backdate(room, room.sessions[2], 2 * MINUTE);
    await ring(room);
    const claim = await claimOn(room, 3);
    await approveBy(room, claim, 1, 2);
    // A ping brings a silent connection back without a new hello.
    room.connections[2].send("ping");
    await room.connections[2].until((message) => message === "pong");
    await expectError(await poll(room, claim), 403, "Invalid claim");
    expect(await claimsIn(room)).toEqual({});
  });
});

describe("cancelling a claim", () => {
  // Two approvals are in, so only the cancelling stands in the way.
  async function ready(room, seat) {
    const claim = await claimOn(room, seat);
    await approveBy(room, claim, 1, 2);
    return claim;
  }

  async function expectCancelled(room, claim) {
    expect(await claimsIn(room)).toEqual({});
    await expectError(await poll(room, claim), 403, "Invalid claim");
  }

  it("happens when the player reconnects", async () => {
    const room = await withoutSeat3();
    const claim = await ready(room, 3);
    await enter(room, room.sessions[2]);
    await expectCancelled(room, claim);
    expect((await room.connections[0].until((message) => message.live.presence[2] === "online")).live.claims)
      .toEqual([]);
  });

  it.each([
    ["acts", (room) => send(room.call, room.code, room.sessions[2], "skip", { step: 0 }), 409, false],
    ["asks for a transfer", (room) => send(room.call, room.code, room.sessions[2], "transfer", {}), 200, true],
    ["leaves a game", (room) => send(room.call, room.code, room.sessions[2], "leave", {}), 200, true],
    ["votes", async (room) => {
      await edit(room, (value) => { Object.assign(value.game, { stage: "vote", team: [1, 2], votes: {} }); });
      const { game } = await stored(room);
      return send(room.call, room.code, room.sessions[2], "vote", { step: game.step, approve: true });
    }, 200, true],
  ])("follows only an action that succeeds: the player %s", async (_label, action, status, cancelled) => {
    const room = await withoutSeat3();
    const claim = await ready(room, 3);
    expect((await action(room)).status).toBe(status);
    if (cancelled) await expectCancelled(room, claim);
    else expect((await poll(room, claim)).status).toBe(200);
  });

  // A lobby with seats 1 and 2 connected and the others long gone.
  async function emptyLobby() {
    const room = await lobby(4);
    room.connections = [await enter(room, room.sessions[0]), await enter(room, room.sessions[1])];
    for (const seat of [3, 4]) await backdate(room, room.sessions[seat - 1], 2 * MINUTE);
    await ring(room);
    return room;
  }

  it.each([
    ["sets ready", (room) => setReady(room.call, room.code, room.sessions[2])],
    ["leaves", (room) => send(room.call, room.code, room.sessions[2], "leave", {})],
    ["is removed", (room) => send(room.call, room.code, room.sessions[0], "kick", {
      playerId: room.sessions[2].playerId,
    })],
  ])("happens in the lobby when the player %s", async (_label, action) => {
    const room = await emptyLobby();
    const claim = await ready(room, 3);
    expect((await action(room)).status).toBe(200);
    await expectCancelled(room, claim);
  });

  it("takes back the approval of a player who is gone", async () => {
    const room = await emptyLobby();
    const claim = await ready(room, 3);
    expect((await send(room.call, room.code, room.sessions[1], "leave", {})).status).toBe(200);
    const pending = await poll(room, claim);
    expect(pending.status).toBe(202);
    expect((await pending.json()).approvals).toBe(1);
  });

  it("happens when the seat moves by a code", async () => {
    const room = await withoutSeat3();
    // Asked for a code first, then went silent.
    const offer = await (await send(room.call, room.code, room.sessions[2], "transfer", {})).json();
    await inRoom(room, async (storage) => {
      const value = await storage.get("room");
      value.live.away[room.sessions[2].playerId] -= 2 * MINUTE;
      await storage.put("room", value);
    });
    const claim = await ready(room, 3);
    expect((await ask(room, { code: offer.code })).status).toBe(200);
    await expectCancelled(room, claim);
  });
});
