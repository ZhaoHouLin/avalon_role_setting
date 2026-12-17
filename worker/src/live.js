// Connections and presence. Nothing here is kept in memory: a room woken from
// hibernation has only its sockets and their attachments.

export const HELLO_TIMEOUT_MS = 10 * 1000;
export const MAX_CONNECTIONS = 50;
export const MAX_SEAT_CONNECTIONS = 3;
// A phone that runs out of battery sends no close, so silence counts as gone.
export const SILENT_MS = 60 * 1000;
export const OFFLINE_MS = 2 * 60 * 1000;
const SKIP_HOST_MS = 3 * 60 * 1000;
const SKIP_ANYONE_MS = 6 * 60 * 1000;

// A socket stays listed for a while after being closed; the mark hides it.
export const openSockets = (ctx) => ctx.getWebSockets().filter((ws) => !ws.deserializeAttachment()?.closed);

export const seatSockets = (ctx, playerId) => openSockets(ctx)
  .filter((ws) => ws.deserializeAttachment()?.playerId === playerId);

export function closeSocket(ws, code, reason) {
  ws.serializeAttachment({ closed: true });
  try { ws.close(code, reason); } catch { /* already closed */ }
}

export function lastSeen(ctx, ws) {
  const pinged = ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
  return Math.max(ws.deserializeAttachment().helloAt, pinged);
}

export const isFresh = (ctx, ws, now) => now - lastSeen(ctx, ws) <= SILENT_MS;

// For each seat: "online", "away" or "offline", and when a seat that is not
// online turns (or turned) offline.
export function survey(ctx, room, now) {
  return room.players.map(({ id }) => {
    const seen = seatSockets(ctx, id).map((ws) => lastSeen(ctx, ws));
    if (seen.some((at) => now - at <= SILENT_MS)) return { status: "online", offlineAt: null };
    const leftAt = Math.max(0, room.live?.away[id] ?? 0, ...seen);
    const offlineAt = leftAt ? leftAt + OFFLINE_MS : 0;
    return { status: now >= offlineAt ? "offline" : "away", offlineAt };
  });
}

const MAX_NOTICES = 20;

export function addNotice(room, type, name, now, extra = {}) {
  if (!room.live) return;
  room.live.notices = [...room.live.notices, { at: now, type, name, ...extra }].slice(-MAX_NOTICES);
}

export const anyOnline = (seats) => seats.some((seat) => seat.status === "online");

// The next online seat after the given index, wrapping around; -1 if there is no other.
export function nextOnline(seats, from) {
  for (let k = 1; k < seats.length; k += 1) {
    const index = (from + k) % seats.length;
    if (seats[index].status === "online") return index;
  }
  return -1;
}

export function makeHost(room, index, now) {
  room.players.forEach((player, i) => { player.isHost = i === index; });
  addNotice(room, "host-changed", room.players[index].name, now);
}

// Deals with one thing that an absent player holds up. Returns false if there is nothing left.
function settleOne(room, seats, now) {
  const host = room.players.findIndex((player) => player.isHost);
  if (seats[host].status === "offline") {
    const heir = nextOnline(seats, host);
    if (heir >= 0) {
      makeHost(room, heir, now);
      return true;
    }
  }
  return false;
}

// Handles everything that can be, unless there is nobody online to see it.
export function settle(ctx, room, now) {
  const seats = survey(ctx, room, now);
  while (anyOnline(seats) && settleOne(room, seats, now));
  return seats;
}

// When to look at the room again while somebody is online, otherwise null.
export function nextCheck(room, seats, now) {
  if (!anyOnline(seats)) return null;
  const turning = seats.filter((seat) => seat.status === "away").map((seat) => seat.offlineAt);
  return Math.min(now + OFFLINE_MS, room.live.expireAt, ...turning);
}

export const skipTimes = (room) => (room.game && room.game.stage !== "over"
  ? { host: room.stepAt + SKIP_HOST_MS, anyone: room.stepAt + SKIP_ANYONE_MS }
  : null);

export function liveData(room, seats) {
  return { presence: seats.map((seat) => seat.status), skip: skipTimes(room), notices: room.live.notices };
}

export function parseHello(message) {
  if (typeof message !== "string" || new TextEncoder().encode(message).byteLength > 4096) return null;
  let body;
  try { body = JSON.parse(message); } catch { return null; }
  return body?.type === "hello" && typeof body.token === "string" ? body : null;
}
