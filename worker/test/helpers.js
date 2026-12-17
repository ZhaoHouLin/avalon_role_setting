import { exports } from "cloudflare:workers";
import { expect } from "vitest";

export const origin = "https://zhaohoulin.github.io";

// Each caller gets its own source address so that tests never share a rate limit bucket.
export function newIp() {
  const [a, b, c] = crypto.getRandomValues(new Uint8Array(3));
  return `10.${a}.${b}.${c}`;
}

export function client(ip = newIp()) {
  return (path, options = {}) => exports.default.fetch(`https://avalon.test${path}`, {
    ...options,
    headers: { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": ip, ...options.headers },
  });
}

export const bearer = (session) => ({ Authorization: `Bearer ${session.token}` });

export async function createRoom(call, hostName = "Host") {
  const response = await call("/api/rooms", { method: "POST", body: JSON.stringify({ hostName }) });
  return response.json();
}

export const join = (call, code, name) => call(`/api/rooms/${code}/join`, {
  method: "POST", body: JSON.stringify({ name }),
});

export const setReady = (call, code, session) => call(`/api/rooms/${code}/ready`, {
  method: "POST", headers: bearer(session), body: JSON.stringify({ ready: true }),
});

export const start = (call, code, session) => call(`/api/rooms/${code}/start`, {
  method: "POST", headers: bearer(session), body: "{}",
});

export const send = (call, code, session, action, body) => call(`/api/rooms/${code}/${action}`, {
  method: "POST", headers: bearer(session), body: JSON.stringify(body),
});

export async function readMe({ call, code }, session) {
  const response = await call(`/api/rooms/${code}/me`, { headers: bearer(session) });
  expect(response.status).toBe(200);
  return response.json();
}

// Fills a room through the API. sessions[i] belongs to the player in seat i + 1.
export async function lobby(playerCount) {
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

export async function readyAndStart({ call, code, sessions }) {
  for (const session of sessions) expect((await setReady(call, code, session)).status).toBe(200);
  const response = await start(call, code, sessions[0]);
  expect(response.status).toBe(200);
  return response.json();
}

export async function startedRoom(playerCount) {
  const room = await lobby(playerCount);
  await readyAndStart(room);
  return room;
}

// Sends one action from a seat and expects it to be accepted.
export async function play(room, seat, action, body) {
  const response = await send(room.call, room.code, room.sessions[seat - 1], action, body);
  expect(response.status).toBe(200);
  return response.json();
}

export const current = async (room) => (await readMe(room, room.sessions[0])).game;

export async function propose(room, seats) {
  const { step, leader } = await current(room);
  return play(room, leader, "team", { step, seats });
}

// The first `yes` seats approve, the others reject.
export async function voteAll(room, yes) {
  const { step } = await current(room);
  let body;
  for (let seat = 1; seat <= room.sessions.length; seat += 1) {
    body = await play(room, seat, "vote", { step, approve: seat <= yes });
  }
  return body;
}
