import { runDurableObjectAlarm } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { bearer, client, createRoom, join, setReady, start } from "./helpers.js";

// Expected values are deliberately written out here instead of being imported from
// the game code, so that a wrong rule in the code cannot also change the expectation.
const ROLES_BY_PLAYER_COUNT = {
  5: ["merlin", "percival", "loyal", "morgana", "assassin"],
  6: ["merlin", "percival", "loyal", "loyal", "morgana", "assassin"],
  7: ["merlin", "percival", "loyal", "loyal", "morgana", "assassin", "oberon"],
  8: ["merlin", "percival", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin"],
  9: ["merlin", "percival", "loyal", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin"],
  10: ["merlin", "percival", "loyal", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin", "oberon"],
};

const VISIBLE_TO = {
  merlin: ["morgana", "assassin", "oberon"],
  percival: ["merlin", "morgana"],
  assassin: ["mordred", "morgana"],
  morgana: ["mordred", "assassin"],
  mordred: ["morgana", "assassin"],
  loyal: [],
  oberon: [],
};

// Fills a room through the API. sessions[i] belongs to the player in seat i + 1.
async function lobby(playerCount) {
  const call = client();
  const host = await createRoom(call);
  const sessions = [host];
  for (let i = 2; i <= playerCount; i += 1) {
    const response = await join(call, host.roomCode, `Player ${i}`);
    expect(response.status).toBe(201);
    sessions.push(await response.json());
  }
  return { call, host, code: host.roomCode, sessions };
}

async function readyAll({ call, code, sessions }) {
  for (const session of sessions) expect((await setReady(call, code, session)).status).toBe(200);
}

async function startedGame(playerCount) {
  const room = await lobby(playerCount);
  await readyAll(room);
  const response = await start(room.call, room.code, room.host);
  expect(response.status).toBe(200);
  return { ...room, started: await response.json() };
}

const me = async ({ call, code }, session) => {
  const response = await call(`/api/rooms/${code}/me`, { headers: bearer(session) });
  expect(response.status).toBe(200);
  return response.json();
};

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

function expectPublicPlayers(players) {
  for (const player of players) expect(Object.keys(player).sort()).toEqual(["id", "isHost", "name", "ready"]);
}

function expectNoTokens(body, sessions) {
  const text = JSON.stringify(body);
  for (const session of sessions) expect(text).not.toContain(session.token);
}

describe("room size", () => {
  it("cannot start with 4 players", async () => {
    const room = await lobby(4);
    await readyAll(room);
    await expectError(await start(room.call, room.code, room.host), 409, "Game requires 5 to 10 players");
  });

  it("refuses an 11th player", async () => {
    const room = await lobby(10);
    await expectError(await join(room.call, room.code, "Player 11"), 409, "Room is full");
  });
});

describe("dealt roles and knowledge", () => {
  it.each([5, 6, 7, 8, 9, 10])("deals the expected roles and hints to %i players", async (playerCount) => {
    const room = await startedGame(playerCount);
    const roles = [];
    for (const [index, session] of room.sessions.entries()) {
      const { playerId, players, role } = await me(room, session);
      expect(playerId).toBe(session.playerId);
      expect(players[index].id).toBe(session.playerId);
      expect(role.seat).toBe(index + 1);
      roles.push(role);
    }
    expect(roles.map((role) => role.id).sort()).toEqual([...ROLES_BY_PLAYER_COUNT[playerCount]].sort());

    for (const role of roles) {
      const seats = roles.flatMap((other, index) => (VISIBLE_TO[role.id].includes(other.id) ? [index + 1] : []));
      // Whom this role knows, as seats; the page shows them by name. No numbers in words.
      expect({ id: role.id, knows: role.knows }).toEqual({ id: role.id, knows: seats });
      expect(role).not.toHaveProperty("hint");
    }
  });
});

describe("secrecy", () => {
  it("never puts roles, hints, allegiances or other players' tokens in shared responses", async () => {
    const call = client();
    const host = await createRoom(call);
    const code = host.roomCode;
    const sessions = [host];
    for (let i = 2; i <= 10; i += 1) {
      const body = await (await join(call, code, `Player ${i}`)).json();
      expect(Object.keys(body).sort()).toEqual(["phase", "playerId", "players", "roomCode", "rules", "table", "token"]);
      expect(Object.keys(body.rules).sort()).toEqual(["custom", "lady", "lancelot", "roles"]);
      expectPublicPlayers(body.players);
      expectNoTokens(body, sessions);
      sessions.push(body);
    }
    await readyAll({ call, code, sessions });
    const lobbyState = await (await call(`/api/rooms/${code}`)).json();
    const started = await (await start(call, code, host)).json();
    const playingState = await (await call(`/api/rooms/${code}`)).json();
    for (const body of [lobbyState, started, playingState]) {
      expect(Object.keys(body).sort()).toEqual(["phase", "players", "roomCode", "rules", "table"]);
      expect(body.rules).toEqual({ roles: ["percival", "morgana", "mordred", "oberon"], lady: true, lancelot: 1, custom: { roles: false, lady: false } });
      expect(body.players).toHaveLength(10);
      expectPublicPlayers(body.players);
      expectNoTokens(body, sessions);
    }
  });

  it("answers 401 to a missing, wrong or other room's token", async () => {
    const room = await startedGame(5);
    const other = await startedGame(5);
    for (const headers of [{}, bearer({ token: "0".repeat(64) }), bearer(other.host)]) {
      const response = await room.call(`/api/rooms/${room.code}/me`, { headers });
      await expectError(response, 401, "Invalid session");
    }
  });
});

describe("game lifecycle", () => {
  it("returns the same role every time", async () => {
    const room = await startedGame(5);
    for (const session of room.sessions) expect(await me(room, session)).toEqual(await me(room, session));
  });

  it("refuses joining or starting again after the game has started", async () => {
    const room = await startedGame(5);
    await expectError(await join(room.call, room.code, "Late"), 409, "Game already started");
    await expectError(await start(room.call, room.code, room.host), 409, "Game already started");
  });

  it("refuses a name that differs only in case", async () => {
    const call = client();
    const { roomCode } = await createRoom(call, "Alice");
    await expectError(await join(call, roomCode, "aLiCE"), 409, "Name already in use");
  });

  it("refuses a name that only looks different: full-width letters, spaces or invisible characters", async () => {
    const call = client();
    const { roomCode } = await createRoom(call, "小明 Lee");
    for (const name of ["小明Lee", "小明　Ｌｅｅ", "小\u200b明 lee", "\ufeff小明 LEE"]) {
      await expectError(await join(call, roomCode, name), 409, "Name already in use");
    }
    expect((await join(call, roomCode, "小明 Li")).status).toBe(201);
  });

  it("forgets the room once it expires", async () => {
    const room = await startedGame(5);
    const stub = env.ROOMS.get(env.ROOMS.idFromName(room.code));
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const response = await room.call(`/api/rooms/${room.code}/me`, { headers: bearer(room.host) });
    await expectError(response, 404, "Room not found");
  });
});
