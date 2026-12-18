import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { newIp, origin } from "./helpers.js";

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;

// Every call comes from its own address unless the test names one.
export const upgrade = (code, headers = {}) => exports.default.fetch(`https://avalon.test/api/rooms/${code}/ws`, {
  headers: { Origin: origin, Upgrade: "websocket", "CF-Connecting-IP": newIp(), ...headers },
});

// An open connection that keeps everything it receives.
export async function connect({ code }, { ip } = {}) {
  const response = await upgrade(code, ip ? { "CF-Connecting-IP": ip } : {});
  expect(response.status).toBe(101);
  const ws = response.webSocket;
  const inbox = [];
  let read = 0;
  let wake = () => {};
  ws.addEventListener("message", ({ data }) => {
    inbox.push(data === "pong" ? data : JSON.parse(data));
    wake();
  });
  const closed = new Promise((resolve) => ws.addEventListener("close", (event) => resolve(event.code)));
  ws.accept();

  // The oldest message not yet read, waiting for it for up to 2 seconds.
  const next = async () => {
    const deadline = Date.now() + 2 * SECOND;
    while (read >= inbox.length) {
      if (Date.now() >= deadline) throw new Error("No message within 2 seconds");
      await new Promise((resolve) => { wake = resolve; setTimeout(resolve, 50); });
    }
    return inbox[read++];
  };
  // Reads until a message satisfies the condition.
  const until = async (accepts) => {
    for (;;) {
      const message = await next();
      if (accepts(message)) return message;
    }
  };
  return { ws, inbox, next, until, closed, send: (value) => ws.send(typeof value === "string" ? value : JSON.stringify(value)) };
}

// Connects and says hello; `first` is the state that answered it.
export async function enter(room, session, options) {
  const connection = await connect(room, options);
  connection.send({ type: "hello", token: session.token });
  connection.first = await connection.next();
  expect(connection.first.type).toBe("state");
  return connection;
}

export async function enterAll(room) {
  const connections = [];
  for (const session of room.sessions) connections.push(await enter(room, session));
  return connections;
}

export const roomStub = (room) => env.ROOMS.get(env.ROOMS.idFromName(room.code));
export const inRoom = (room, run) => runInDurableObject(roomStub(room), (_, state) => run(state.storage, state));
export const stored = (room) => inRoom(room, (storage) => storage.get("room"));
export const ring = (room) => runDurableObjectAlarm(roomStub(room));

// Rewrites the stored room.
export const edit = (room, change) => inRoom(room, async (storage) => {
  const value = await storage.get("room");
  change(value);
  await storage.put("room", value);
});

// Makes one seat's absence look older: its open connections and its leaving time.
export const backdate = (room, session, ms) => inRoom(room, async (storage, state) => {
  for (const ws of state.getWebSockets()) {
    const attachment = ws.deserializeAttachment();
    if (attachment?.playerId === session.playerId) {
      ws.serializeAttachment({ ...attachment, helloAt: attachment.helloAt - ms });
    }
  }
  const value = await storage.get("room");
  if (value.live?.away[session.playerId]) {
    value.live.away[session.playerId] -= ms;
    await storage.put("room", value);
  }
});
