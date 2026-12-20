// Connections and presence. Nothing here is kept in memory: a room woken from
// hibernation has only its sockets and their attachments.

import {
  assassinationHeir, closeVote, evilSeats, forfeitAssassination, passAssassination, playForAbsent, skipLady, skipLeader,
} from "./game.js";

export const HELLO_TIMEOUT_MS = 10 * 1000;
export const MAX_CONNECTIONS = 50;
export const MAX_SEAT_CONNECTIONS = 3;
// Connections that have not said hello yet. Seats (10 x 3) plus these make MAX_CONNECTIONS.
export const MAX_WAITING_CONNECTIONS = 20;
// A phone that runs out of battery sends no close, so silence counts as gone.
export const SILENT_MS = 60 * 1000;
export const OFFLINE_MS = 2 * 60 * 1000;
const EVIL_GONE_MS = 5 * 60 * 1000;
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
    // Whoever pressed leave has been offline since then.
    const offlineAt = leftAt ? leftAt + OFFLINE_MS : room.live?.left?.[id] ?? 0;
    return { status: now >= offlineAt ? "offline" : "away", offlineAt };
  });
}

// Entries of `live` that are filed under a player and lapse at `until`. A field
// exists only while it holds something.
const LAPSING = ["transfers", "claims"];

export function dropEntry(live, field, playerId) {
  if (!live?.[field]) return;
  delete live[field][playerId];
  if (!Object.keys(live[field]).length) delete live[field];
}

export function prune(live, now) {
  for (const field of LAPSING) {
    for (const [playerId, { until }] of Object.entries(live[field] ?? {})) {
      if (until <= now) dropEntry(live, field, playerId);
    }
  }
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

// The step's start moves with the step, and with it the times for skipping.
export function moveOn(room, next, now) {
  if (next.step !== room.game.step) room.stepAt = now;
  room.game = next;
}

// Moves the current step on because somebody asked, whether or not those it
// waits for are online.
export function skipStep(room, seats, now) {
  const { game } = room;
  if (game.stage === "team") {
    const online = nextOnline(seats, game.leader - 1);
    room.game = skipLeader(game, (online >= 0 ? online : game.leader % seats.length) + 1);
  } else if (game.stage === "vote") {
    room.game = closeVote(game);
  } else if (game.stage === "quest") {
    room.game = playForAbsent(game, game.team.filter((seat) => !Object.hasOwn(game.cards, seat)));
  } else if (game.stage === "lady") {
    room.game = skipLady(game);
  } else {
    const heir = assassinationHeir(game, (seat) => seats[seat - 1].status === "online");
    room.game = heir ? passAssassination(game, heir, { skipped: true }) : forfeitAssassination(game);
  }
  // Also when the step stays: everybody is told of a skip, so the wait starts over.
  room.stepAt = now;
}

// When good wins because no evil player is left to name Merlin; null while one
// of them is online or only away.
function evilDeadline(room, seats) {
  if (room.game?.stage !== "assassin") return null;
  const evil = evilSeats(room.game).map((seat) => seats[seat - 1]);
  if (evil.some((seat) => seat.status !== "offline")) return null;
  return Math.max(room.stepAt, ...evil.map((seat) => seat.offlineAt)) + EVIL_GONE_MS;
}

function settleGame(room, seats, now) {
  const { game } = room;
  if (!game || game.stage === "over") return false;
  const gone = (seat) => seats[seat - 1].status === "offline";
  const apply = (next) => {
    moveOn(room, next, now);
    return true;
  };

  if (game.stage === "team" && gone(game.leader)) {
    const heir = nextOnline(seats, game.leader - 1);
    if (heir < 0) return false;
    addNotice(room, "leader-skipped", room.players[game.leader - 1].name, now);
    return apply(skipLeader(game, heir + 1));
  }
  if (game.stage === "vote") {
    const missing = room.players.map((_, index) => index + 1).filter((seat) => !Object.hasOwn(game.votes, seat));
    if (missing.every(gone)) return apply(closeVote(game));
  }
  if (game.stage === "quest") {
    const missing = game.team.filter((seat) => !Object.hasOwn(game.cards, seat) && gone(seat));
    if (missing.length) return apply(playForAbsent(game, missing));
  }
  if (game.stage === "lady" && gone(game.lady.holder)) {
    addNotice(room, "lady-skipped", room.players[game.lady.holder - 1].name, now);
    return apply(skipLady(game));
  }
  if (game.stage === "assassin") {
    // A change of hands leaves no notice and no new step: only the two seats may know.
    const deadline = evilDeadline(room, seats);
    if (deadline !== null) return now >= deadline && apply(forfeitAssassination(game));
    if (gone(game.assassin)) {
      const heir = assassinationHeir(game, (seat) => seats[seat - 1].status === "online");
      if (heir) return apply(passAssassination(game, heir));
    }
  }
  return false;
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
  return settleGame(room, seats, now);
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
  const deadline = evilDeadline(room, seats);
  if (deadline > now) turning.push(deadline);
  return Math.min(now + OFFLINE_MS, room.live.expireAt, ...turning);
}

export const skipTimes = (room) => (room.game && room.game.stage !== "over"
  ? { host: room.stepAt + SKIP_HOST_MS, anyone: room.stepAt + SKIP_ANYONE_MS }
  : null);

// What everybody may see of the claims, by seat. The key stays out.
function claimList(room) {
  const nameOf = (id) => room.players.find((player) => player.id === id).name;
  return room.players.flatMap(({ id, name }) => {
    const claim = room.live.claims?.[id];
    return claim
      ? [{ id: claim.id, name, check: claim.check, approvals: claim.approvals.map(nameOf), until: claim.until }]
      : [];
  });
}

export function liveData(room, seats) {
  return {
    presence: seats.map((seat) => seat.status), skip: skipTimes(room), notices: room.live.notices,
    claims: claimList(room),
  };
}

export function parseHello(message) {
  if (typeof message !== "string" || new TextEncoder().encode(message).byteLength > 4096) return null;
  let body;
  try { body = JSON.parse(message); } catch { return null; }
  return body?.type === "hello" && typeof body.token === "string" ? body : null;
}
