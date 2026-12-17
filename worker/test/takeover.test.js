// Every way of getting at a seat that is not one's own. A refusal is compared as a
// whole body, so it can carry neither a session nor a role.
import { describe, expect, it } from "vitest";
import { bearer, client, readMe, send } from "./helpers.js";
import { backdate, connect, edit, enter, MINUTE, ring, stored } from "./socket.js";
import { close, table, vanish } from "./table.js";

// Seat 3 of the deal in table(): the seat everybody here is after.
const SEAT = 3;
const ROLE = "loyal";

const ask = (room, body, headers = {}) => client()(`/api/rooms/${room.code}/claim`, {
  method: "POST", headers, body: JSON.stringify(body),
});
const as = (room, seat, action, body = {}) => send(room.call, room.code, room.sessions[seat - 1], action, body);
const askFor = (room, seat = SEAT, headers) => ask(room, { playerId: room.sessions[seat - 1].playerId }, headers);
const poll = (room, { claim, key }) => ask(room, { claim, key });
const approve = (room, seat, claim) => as(room, seat, "claim/approve", { claim: claim.claim });
const codeFor = async (room, seat = SEAT) => (await (await as(room, seat, "transfer")).json()).code;

async function claimOn(room, seat = SEAT) {
  const response = await askFor(room, seat);
  expect(response.status).toBe(202);
  return response.json();
}

async function approveBy(room, claim, ...seats) {
  for (const seat of seats) expect((await approve(room, seat, claim)).status).toBe(200);
}

// The seat is still held by the session it had, which still sees its role.
async function expectUntouched(room, seat = SEAT, role = ROLE) {
  expect((await stored(room)).players[seat - 1].token).toBe(room.sessions[seat - 1].token);
  expect((await readMe(room, room.sessions[seat - 1])).role.id).toBe(role);
}

async function refused(room, response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
  await expectUntouched(room);
}

async function pending(room, claim, approvals) {
  const response = await poll(room, claim);
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ approvals, needed: 2, expiresAt: claim.expiresAt });
  await expectUntouched(room);
}

const badCode = (room, response) => refused(room, response, 403, "Invalid code");
const badClaim = (room, response) => refused(room, response, 403, "Invalid claim");

async function withoutSeat3() {
  const room = await table();
  await vanish(room, SEAT);
  return room;
}

describe("a code that will not do", () => {
  it("has been used", async () => {
    const room = await table();
    const code = await codeFor(room);
    const first = await (await ask(room, { code })).json();
    const response = await ask(room, { code });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Invalid code" });
    // The seat stays with whoever used it first.
    expect((await readMe(room, first)).role.id).toBe(ROLE);
  });

  it("has lapsed", async () => {
    const room = await table();
    const code = await codeFor(room);
    await edit(room, (value) => { value.live.transfers[room.sessions[SEAT - 1].playerId].until -= 2 * MINUTE; });
    await badCode(room, await ask(room, { code }));
  });

  it("was replaced by a newer one", async () => {
    const room = await table();
    const code = await codeFor(room);
    await codeFor(room);
    await badCode(room, await ask(room, { code }));
  });

  it.each([
    ["made up", "0".repeat(64)], ["empty", ""], ["a number", 1], ["null", null], ["a list", ["0"]],
  ])("is %s", async (_label, code) => {
    const room = await table();
    await codeFor(room);
    await badCode(room, await ask(room, { code }));
  });

  it("is from another room", async () => {
    const [room, other] = [await table(), await table()];
    await codeFor(room);
    await badCode(room, await ask(room, { code: await codeFor(other) }));
    await expectUntouched(other);
  });
});

describe("a seat with somebody at it", () => {
  it("cannot be asked for while online", async () => {
    const room = await table();
    await refused(room, await askFor(room), 409, "Player is not offline");
  });

  it("cannot be asked for while only away", async () => {
    const room = await table();
    await close(room, SEAT);
    await backdate(room, room.sessions[SEAT - 1], MINUTE);
    await refused(room, await askFor(room), 409, "Player is not offline");
  });
});

describe("a claim without enough behind it", () => {
  it("has no approval", async () => {
    const room = await withoutSeat3();
    await pending(room, await claimOn(room), 0);
  });

  it("has one approval", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1);
    await pending(room, claim, 1);
  });

  it("has one player approving twice", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1, 1);
    await pending(room, claim, 1);
  });

  it("is approved by the seat itself", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1);
    await refused(room, await approve(room, SEAT, claim), 403, "You cannot approve your own seat");
    await pending(room, claim, 1);
  });

  it("is approved by a player without a connection", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1);
    await close(room, 2);
    await refused(room, await approve(room, 2, claim), 409, "Only a connected player can approve");
    await pending(room, claim, 1);
  });

  it("is approved with sessions of another room", async () => {
    const [room, other] = [await withoutSeat3(), await table()];
    const claim = await claimOn(room);
    for (const seat of [1, 2]) {
      const response = await send(room.call, room.code, other.sessions[seat - 1], "claim/approve", { claim: claim.claim });
      await refused(room, response, 401, "Invalid session");
    }
    await pending(room, claim, 0);
  });
});

describe("asking with what one should not have", () => {
  it("is refused to a player who has a seat already", async () => {
    const room = await withoutSeat3();
    for (const seat of [1, SEAT]) {
      const response = await askFor(room, SEAT, bearer(room.sessions[seat - 1]));
      await refused(room, response, 409, "You already have a seat");
    }
    expect((await stored(room)).live).not.toHaveProperty("claims");
  });

  it("gets nothing with a wrong key", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1, 2);
    await badClaim(room, await poll(room, { claim: claim.claim, key: "0".repeat(64) }));
    await badClaim(room, await ask(room, { claim: claim.claim }));
  });

  it("gets nothing with the key of another claim", async () => {
    const room = await table();
    await vanish(room, SEAT, 4);
    const [wanted, own] = [await claimOn(room), await claimOn(room, 4)];
    await approveBy(room, wanted, 1, 2);
    await badClaim(room, await poll(room, { claim: wanted.claim, key: own.key }));
    await expectUntouched(room, 4, "morgana");
  });
});

describe("approved too early or collected too late", () => {
  it("is off when the player is back before it is collected", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1, 2);
    await enter(room, room.sessions[SEAT - 1]);
    await badClaim(room, await poll(room, claim));
  });

  it("is off when it has lapsed, approvals and all", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1, 2);
    await edit(room, (value) => { value.live.claims[room.sessions[SEAT - 1].playerId].until -= 2 * MINUTE; });
    await ring(room);
    await badClaim(room, await poll(room, claim));
  });
});

describe("two at once", () => {
  // Exactly one of the two gets a session, and it is the one that works.
  async function oneWins(room, responses, message) {
    expect(responses.map((response) => response.status).sort()).toEqual([200, 403]);
    const winner = await responses.find((response) => response.status === 200).json();
    expect(await responses.find((response) => response.status === 403).json()).toEqual({ error: message });
    expect((await stored(room)).players[SEAT - 1].token).toBe(winner.token);
    expect((await readMe(room, winner)).role.id).toBe(ROLE);
  }

  it("gives a code's seat to one", async () => {
    const room = await table();
    const code = await codeFor(room);
    await oneWins(room, await Promise.all([ask(room, { code }), ask(room, { code })]), "Invalid code");
  });

  it("gives an approved claim's seat to one", async () => {
    const room = await withoutSeat3();
    const claim = await claimOn(room);
    await approveBy(room, claim, 1, 2);
    await oneWins(room, await Promise.all([poll(room, claim), poll(room, claim)]), "Invalid claim");
  });
});

describe.each([
  ["by a code", async (room) => ask(room, { code: await codeFor(room) })],
  ["by approval", async (room) => {
    await vanish(room, SEAT);
    const claim = await claimOn(room);
    await approveBy(room, claim, 1, 2);
    return poll(room, claim);
  }],
])("after the seat moved %s", (_label, move) => {
  async function moved() {
    const room = await table();
    const before = await readMe(room, room.sessions[SEAT - 1]);
    await edit(room, (value) => { Object.assign(value.game, { stage: "vote", team: [1, 2] }); });
    const response = await move(room);
    expect(response.status).toBe(200);
    const { token } = await response.json();
    const { step } = (await stored(room)).game;
    return { room, before, step, fresh: { ...room.sessions[SEAT - 1], token } };
  }

  it("leaves the old session with nothing", async () => {
    const { room, step } = await moved();
    const old = room.sessions[SEAT - 1];
    const untouched = await stored(room);
    const attempts = [
      room.call(`/api/rooms/${room.code}/me`, { headers: bearer(old) }),
      as(room, SEAT, "vote", { step, approve: true }),
      as(room, SEAT, "leave"),
      as(room, SEAT, "transfer"),
      as(room, SEAT, "claim/approve", { claim: "x" }),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Invalid session" });
    }
    const connection = await connect(room);
    connection.send({ type: "hello", token: old.token });
    expect(await connection.closed).toBe(4401);
    expect(connection.inbox).toEqual([]);
    expect(await stored(room)).toEqual(untouched);
  });

  it("gives the new one everything the old one had", async () => {
    const { room, before, step, fresh } = await moved();
    const me = await readMe(room, fresh);
    expect(me.role).toEqual(before.role);
    expect(me.playerId).toBe(before.playerId);
    const { first } = await enter(room, fresh);
    expect(first.state).toEqual(me);
    expect((await send(room.call, room.code, fresh, "vote", { step, approve: true })).status).toBe(200);
    const offer = await send(room.call, room.code, fresh, "transfer", {});
    expect(offer.status).toBe(200);
    expect((await ask(room, await offer.json().then(({ code }) => ({ code })))).status).toBe(200);
  });
});
