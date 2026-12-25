import {
  getKnowledge, LANCELOT_VARIANTS, OPTIONAL_ROLES, resolveRules, roleCard, roleList, ROLES,
} from "../../app/utils/avalon.js";
import { overMiddle, SEAT_BOUNDS } from "../../app/utils/table-view.js";
import { applyAction, failsNeeded, LOYALTY_DECK, newGame, RuleError, sideOf, teamSize } from "./game.js";
import {
  addNotice, anyOnline, closeSocket, dropEntry, HELLO_TIMEOUT_MS, isFresh, lastSeen, liveData, makeHost,
  MAX_CONNECTIONS, MAX_SEAT_CONNECTIONS, MAX_WAITING_CONNECTIONS, moveOn, nextCheck, nextOnline, openSockets, parseHello, prune, seatSockets,
  settle, SILENT_MS, skipStep, skipTimes, survey,
} from "./live.js";
import { allowanceLeft, JOINS, RECONNECTS, ROOM_WRITE_CAP, SEAT_CHANGES, sourceKey, useAllowance } from "./limits.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_PLAYERS = 10;
const MIN_PLAYERS = 5;
const ROOM_IDLE_MS = 6 * 60 * 60 * 1000;
const ROOM_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const ALARM_TOLERANCE_MS = 60 * 1000;
// An action pushes back the time the room is forgotten, but only in steps of this size: a request
// repeated over and over must not be a write every time.
const EXPIRY_STEP_MS = 10 * 60 * 1000;
// A seat seen over HTTP is not written again within this time; and when nobody is online and one
// comes back, the others' leaving times are moved up to now unless they are this recent.
const PRESENCE_TOLERANCE_MS = 60 * 1000;
const MAX_BODY_BYTES = 4096;
const TAKEOVER_MS = 2 * 60 * 1000;
const APPROVALS_NEEDED = 2;

function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

function opaqueToken() {
  return Array.from(randomBytes(32), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function roomCode() {
  return Array.from(randomBytes(8), (byte) => CODE_ALPHABET[byte & 31]).join("");
}

function error(status, message) {
  return Response.json({ error: message }, { status });
}

// Thrown by save() when a seat or a room has used up an allowance; nothing has been stored by then.
class BudgetError extends Error {}


const tooLarge = () => error(413, "Request body too large");

// Counts the bytes as they arrive because Content-Length may be missing or wrong.
// Returns null once the body is over the limit.
async function readText(request) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

// Characters with no look of their own: format and control characters and the default-ignorable
// ones (joiners, direction marks, variation selectors, fillers). Inside an emoji the joiner, the
// style mark and the tags are part of the picture, so there they stay.
// U+2800 (the braille blank) is a symbol to Unicode, but it is drawn as an empty cell: a name with
// it looks the same as one without, and a name of only that shows nothing.
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\u2800]/gu;
const EMOJI_PART = "\\p{Extended_Pictographic}(?:\\p{Emoji_Modifier}|[\\u{FE0F}\\u{E0020}-\\u{E007F}])*";
// A keycap (1️⃣, #️⃣, *️⃣) starts with a plain digit, # or *, which is no picture on its own: the
// style mark counts as part of it only in the whole sequence, with the keycap mark after it.
const KEYCAP = "[0-9#*]\\u{FE0F}?\\u{20E3}";
const EMOJI = new RegExp(`${KEYCAP}|${EMOJI_PART}(?:\\u{200D}${EMOJI_PART})*`, "gu");
function visible(text) {
  let shown = "";
  let last = 0;
  for (const match of text.matchAll(EMOJI)) {
    shown += text.slice(last, match.index).replace(UNSEEN, "") + match[0];
    last = match.index + match[0].length;
  }
  return shown + text.slice(last).replace(UNSEEN, "");
}

// A name is kept without what cannot be seen; with nothing left it is no name.
function cleanName(value) {
  if (typeof value !== "string") return null;
  const name = visible(value).trim();
  return name.length > 0 && [...name].length <= 24 ? name : null;
}

const TABLES = ["round", "square"];

function publicRoom(room) {
  return {
    roomCode: room.roomCode,
    phase: room.phase,
    // Rooms made before the host could choose have no shape stored.
    table: room.table ?? "round",
    // Where a seat sits in the table box, once the host has placed the seats.
    players: room.players.map(({ id, name, ready, isHost, x, y }) => (x === undefined ? { id, name, ready, isHost } : { id, name, ready, isHost, x, y })),
    // The roles and rules the next game is dealt with, worked out for the players there are now.
    rules: resolveRules(room.players.length, room.rules),
  };
}

// The host sends all three choices; null means "the usual for this many players".
function rulesProblem(body) {
  const problem = objectProblem(body);
  if (problem) return problem;
  const keys = Object.keys(body);
  if (keys.length !== 3 || !["roles", "lady", "lancelot"].every((key) => keys.includes(key))) {
    return "Send roles, lady and lancelot";
  }
  const { roles, lady, lancelot } = body;
  if (roles !== null && (!Array.isArray(roles) || roles.length > OPTIONAL_ROLES.length
    || !Array.from(roles).every((id) => OPTIONAL_ROLES.includes(id)) || new Set(roles).size !== roles.length)) {
    return "roles must be null or a list of optional roles";
  }
  if (lady !== null && typeof lady !== "boolean") return "lady must be null or a boolean";
  if (!LANCELOT_VARIANTS.includes(lancelot)) return "lancelot must be 1, 2 or 3";
  return null;
}

// The fields each action takes from the request body besides step.
const ACTION_FIELDS = {
  team: ["seats", Array.isArray, "a list"],
  vote: ["approve", (value) => typeof value === "boolean", "a boolean"],
  quest: ["success", (value) => typeof value === "boolean", "a boolean"],
  assassinate: ["seat", Number.isInteger, "an integer"],
  lady: ["seat", Number.isInteger, "an integer"],
  abort: null,
  rematch: null,
  skip: null,
};

// Where seats sit in the table box: x and y from 0 to 1. Turns go round them in the order of their
// angle about the middle, clockwise from straight up, as drawn: the box is 1.3 times as tall as wide.
const TABLE_ASPECT = 1.3;
function seatAngle({ x, y }) {
  const angle = Math.atan2(x - 0.5, (0.5 - y) * TABLE_ASPECT);
  return angle < 0 ? angle + 2 * Math.PI : angle;
}
const fromMiddle = ({ x, y }) => Math.hypot(x - 0.5, (y - 0.5) * TABLE_ASPECT);
const byAngle = (a, b) => seatAngle(a) - seatAngle(b) || fromMiddle(a) - fromMiddle(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function seatSpots(spots, count) {
  const inBox = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
  return Array.isArray(spots) && spots.length === count
    && spots.every((spot) => Array.isArray(spot) && spot.length === 2 && inBox(spot[0]) && inBox(spot[1]))
    && new Set(spots.map(([x, y]) => `${x},${y}`)).size === count;
}

const placed = (room) => room.players.length > 0 && room.players.every((player) => typeof player.x === "number" && typeof player.y === "number");

// A newcomer's place: one clear of everybody, where a seat may go (inside the box, not over the word
// in the middle of the table), measured in seat tags (69 × 77 px on the smallest table drawn,
// 310 × 403 px). Round the usual seat ring first, furthest from everybody; with no room there, the
// clear place nearest the ring. Null when there is no clear place at all.
const fourPlaces = (value) => Math.round(value * 10000) / 10000;
function freeSpot(room) {
  const ring = (angle) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    if (room.table === "square") {
      const k = Math.min(0.38 / Math.abs(c || 1e-9), 0.4 / Math.abs(s || 1e-9));
      return { x: 0.5 + c * k, y: 0.5 + s * k };
    }
    return { x: 0.5 + 0.36 * Math.sign(c) * Math.abs(c) ** (2 / 3), y: 0.5 + 0.41 * Math.sign(s) * Math.abs(s) ** (2 / 3) };
  };
  const clearance = (spot) => Math.min(...room.players.map((player) => Math.max((Math.abs(player.x - spot.x) * 310) / 69, (Math.abs(player.y - spot.y) * 403) / 77)));
  const allowed = (spot) => spot.x * 100 >= SEAT_BOUNDS.left && spot.x * 100 <= SEAT_BOUNDS.right && spot.y * 100 >= SEAT_BOUNDS.top
    && spot.y * 100 <= SEAT_BOUNDS.bottom && !overMiddle({ x: spot.x * 100, y: spot.y * 100 });
  const rounded = ({ x, y }) => ({ x: fourPlaces(x), y: fourPlaces(y) });
  const around = Array.from({ length: 96 }, (_, step) => rounded(ring(-Math.PI / 2 + (step * 2 * Math.PI) / 96)));
  let best = null;
  let roomiest = 1;
  for (const spot of around) {
    const clear = clearance(spot);
    if (allowed(spot) && clear >= roomiest) { roomiest = clear + 1e-9; best = spot; }
  }
  if (best) return best;
  const fromRing = (spot) => Math.min(...around.map((point) => Math.hypot((point.x - spot.x) * 310, (point.y - spot.y) * 403)));
  let nearest = Infinity;
  for (let x = SEAT_BOUNDS.left; x <= SEAT_BOUNDS.right; x += 0.5) {
    for (let y = SEAT_BOUNDS.top; y <= SEAT_BOUNDS.bottom; y += 0.5) {
      const spot = rounded({ x: x / 100, y: y / 100 });
      if (!allowed(spot) || clearance(spot) < 1) continue;
      const far = fromRing(spot);
      if (far < nearest) { nearest = far; best = spot; }
    }
  }
  return best;
}

// Names are told apart the way they look: letter case, full-width forms, spaces and characters with
// no look of their own (emoji style marks included) do not make a name different. NFKC can turn one
// such character into another (U+3164 into U+1160), so they are taken out before and after.
const nameKey = (name) => name.replace(UNSEEN, "").normalize("NFKC").replace(UNSEEN, "").replace(/\s/gu, "").toLocaleLowerCase();

function objectProblem(body) {
  if (body === undefined) return "Invalid JSON";
  return !body || typeof body !== "object" || Array.isArray(body) ? "Invalid request body" : null;
}

function bodyProblem(type, body) {
  const problem = objectProblem(body);
  if (problem) return problem;
  if (!Number.isInteger(body.step)) return "step must be an integer";
  if (!ACTION_FIELDS[type]) return null;
  const [field, accepts, kind] = ACTION_FIELDS[type];
  return accepts(body[field]) ? null : `${field} must be ${kind}`;
}

// The acting seat comes from the session, never from the body. An assassination
// names its victim "seat" in the request and "target" in the rules.
function gameAction(type, seat, body) {
  const action = { type, seat, step: body.step };
  if (type === "team") action.seats = body.seats;
  if (type === "vote") action.approve = body.approve;
  if (type === "quest") action.success = body.success;
  if (type === "assassinate" || type === "lady") action.target = body.seat;
  return action;
}

const seatList = (bySeat) => Object.keys(bySeat).map(Number).sort((a, b) => a - b);

// Every field a player may see is listed here; nothing else of the state leaves the room.
function gameView(game, seat) {
  if (!game) return null;
  return {
    id: game.id,
    step: game.step,
    stage: game.stage,
    quest: game.quest,
    leader: game.leader,
    rejects: game.rejects,
    teamSize: teamSize(game),
    failsNeeded: failsNeeded(game),
    team: game.team,
    voted: seatList(game.votes),
    played: seatList(game.cards),
    myVote: game.votes[seat] ?? null,
    myCard: game.cards[seat] ?? null,
    history: game.history,
    results: game.results,
    canAssassinate: game.assassin === seat,
    ended: game.ended,
    roles: game.ended ? game.roles : null,
    // What every player knows about this game: the roles in it, never by seat.
    setup: game.setup ?? null,
    // The side this seat is on now; only a Lancelot's ever changes.
    side: seat ? sideOf(game, seat) : null,
    lady: game.lady ? ladyView(game.lady, seat) : null,
    lancelot: game.lancelot ? lancelotView(game.lancelot) : null,
  };
}

// Who holds her and who looked at whom are open; what was seen goes to the one who looked.
function ladyView(lady, seat) {
  return {
    holder: lady.holder,
    used: lady.used,
    checks: lady.checks.map(({ quest, holder, target, side }) => (holder === seat && target ? { quest, holder, target, side } : { quest, holder, target })),
  };
}

// The cards turned so far are open, and in the second game the coming ones too; the deck is not.
function lancelotView(lancelot) {
  const view = { variant: lancelot.variant, flips: lancelot.flips, switched: lancelot.switched };
  if (lancelot.deck) view.left = lancelot.deck.length;
  if (lancelot.plan) view.plan = lancelot.plan;
  return view;
}

function playerView(room, player) {
  const seat = room.players.indexOf(player) + 1;
  return { ...publicRoom(room), playerId: player.id, role: player.role || null, game: gameView(room.game, seat) };
}

// Steps keep counting across games so that a late request from the last one
// cannot act in the next.
function returnToLobby(room) {
  room.nextStep = room.game.step + 1;
  delete room.game;
  delete room.stepAt;
  for (const player of room.players) {
    delete player.role;
    player.ready = false;
  }
  room.phase = "lobby";
}

function tokenFor(request) {
  const header = request.headers.get("Authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function randomBelow(max) {
  const range = 0x1_0000_0000;
  const limit = Math.floor(range / max) * max;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= limit);
  return value[0] % max;
}

function shuffle(list) {
  const items = [...list];
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomBelow(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function deal(ids, lancelot) {
  const roles = shuffle(ids).map((id) => roleCard(id, lancelot));
  roles.forEach((role, index) => { role.seat = index + 1; });
  // Whom each role knows, as seats: the page names them, as there are no numbers on the table.
  for (const role of roles) role.knows = getKnowledge(role.seat, roles, { lancelot }).sort((a, b) => a - b);
  return roles;
}

// The roles in a game in a fixed order, so that the list says nothing about the seats.
const ROLE_ORDER = Object.keys(ROLES);
const roleSummary = (ids) => [...ids].sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b));

function jsonRequest(path, body, token = "") {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`https://room.internal${path}`, {
    method: "POST", headers, body: JSON.stringify(body),
  });
}

export { Limiter } from "./limiter.js";

export class Room {
  constructor(state) {
    this.state = state;
    this.storage = state.storage;
    // Answered without waking the room.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.helloTimers = new Map();
    // The room as it was loaded, so that saving one that has not changed writes nothing.
    this.loaded = new WeakMap();
  }

  async fetch(request) {
    try {
      return await this.dispatch(request);
    } catch (cause) {
      if (cause instanceof BudgetError) return error(429, cause.message);
      throw cause;
    }
  }

  async dispatch(request) {
    const url = new URL(request.url);
    const route = url.pathname;
    if (request.method === "GET" && route === "/ws") return this.connect();
    if (request.method === "POST" && route === "/internal/create") return this.create(request);
    if (request.method === "POST" && route === "/join") return this.join(request);
    if (request.method === "POST" && route === "/ready") return this.ready(request);
    if (request.method === "POST" && route === "/start") return this.start(request);
    if (request.method === "GET" && route === "/me") return this.me(request);
    if (request.method === "GET" && route === "/state") return this.getState();
    if (request.method === "POST" && route === "/leave") return this.leave(request);
    if (request.method === "POST" && route === "/kick") return this.kick(request);
    if (request.method === "POST" && route === "/seats") return this.seats(request);
    if (request.method === "POST" && route === "/rules") return this.setRules(request);
    if (request.method === "POST" && route === "/transfer") return this.transfer(request);
    if (request.method === "POST" && route === "/claim") return this.claim(request);
    if (request.method === "POST" && route === "/claim/approve") return this.approve(request);
    const type = route.slice(1);
    if (request.method === "POST" && Object.hasOwn(ACTION_FIELDS, type)) return this.act(request, type);
    return error(404, "Not found");
  }

  async load() {
    const room = await this.storage.get("room");
    if (room) this.loaded.set(room, JSON.stringify(room));
    return room;
  }

  // Handles what has become due, stores the room, moves the alarm and tells every
  // connection. Only an action pushes back the time the room is forgotten.
  // A room that has not changed since it was loaded (or since `before`) is not stored again.
  // Setting an alarm is billed as a write, so a small move is not worth one.
  // Allowances, checked only when something is to be written, and refused before anything is:
  // `seat` is the id of the player whose own lobby changes this draws on, `join` draws on the
  // room's joins, and `capped` counts against what the room may write in its life.
  async save(room, { acted = true, before = this.loaded.get(room), seat = null, join = false, capped = acted } = {}) {
    const now = Date.now();
    const expiry = Math.min(now + ROOM_IDLE_MS, room.createdAt + ROOM_MAX_AGE_MS);
    const far = (from, to) => from === undefined || Math.abs(to - from) >= ALARM_TOLERANCE_MS;
    // Later in steps; earlier (the 24 hour cap) at once.
    const pushed = (from, to) => from === undefined || to - from >= EXPIRY_STEP_MS || from - to >= ALARM_TOLERANCE_MS;
    const { live } = room;
    let alarm;
    if (!live) {
      if (acted && pushed(room.alarmAt, expiry)) alarm = expiry;
    } else {
      prune(live, now);
      if (acted && pushed(live.expireAt, expiry)) live.expireAt = expiry;
      // There is one alarm. While somebody is online it is for looking at the
      // room again, and `checking` says so; otherwise it is for deleting it.
      const check = nextCheck(room, settle(this.state, room, now), now);
      if (check !== null) {
        // One already due sooner is left to ring and work it out again.
        if (!live.checking || !(room.alarmAt > now && room.alarmAt <= check)) alarm = check;
        live.checking = true;
      } else if (live.checking ? !(room.alarmAt > now) : far(room.alarmAt, live.expireAt)) {
        // A look-again alarm still ahead is left to ring: a connection that comes back before then
        // finds it set, and one going up and down does not move the alarm each time.
        alarm = live.expireAt;
        live.checking = false;
      }
    }
    if (alarm !== undefined) room.alarmAt = alarm;
    const changed = before === undefined || JSON.stringify(room) !== before;
    if (changed) {
      if (capped && (room.writes ?? 0) >= ROOM_WRITE_CAP) throw new BudgetError("This room has made all the changes it can");
      if (seat) {
        const used = useAllowance(room.budgets?.[seat], SEAT_CHANGES, now);
        if (!used) throw new BudgetError("Too many changes from this seat");
        room.budgets = { ...room.budgets, [seat]: used };
      }
      if (join) {
        const used = useAllowance(room.joins, JOINS, now);
        if (!used) throw new BudgetError("Too many joins in this room");
        room.joins = used;
      }
      // Rows this room has written: this put, and the alarm set with it.
      room.writes = (room.writes ?? 0) + 1 + (alarm !== undefined ? 1 : 0);
      await this.storage.put("room", room);
    }
    if (alarm !== undefined) await this.storage.setAlarm(alarm);
    if (changed) this.loaded.set(room, JSON.stringify(room));
    this.broadcast(room);
  }

  // An action over HTTP shows that a player without a connection is still there,
  // and so that nobody else should get the seat.
  seen(room, player) {
    dropEntry(room.live, "claims", player.id);
    const now = Date.now();
    if (!room.live || seatSockets(this.state, player.id).some((ws) => isFresh(this.state, ws, now))) return;
    // A request repeated over HTTP is not a write each time. This is the time the seat was last
    // seen, not the time it went away, which every leaving writes exactly.
    const at = room.live.away[player.id];
    if (at && now - at < PRESENCE_TOLERANCE_MS) return;
    room.live.away[player.id] = now;
  }

  // Every connection gets its own seat's view. One that cannot be sent to must
  // not keep the others from hearing, or fail the action.
  broadcast(room) {
    if (!room.live) return;
    const now = Date.now();
    const live = liveData(room, survey(this.state, room, now));
    for (const ws of openSockets(this.state)) {
      const { playerId } = ws.deserializeAttachment() ?? {};
      const player = room.players.find((candidate) => candidate.id === playerId);
      if (!player) continue;
      try {
        ws.send(JSON.stringify({ type: "state", now, state: playerView(room, player), live }));
      } catch (cause) {
        console.error(cause);
      }
    }
  }

  async connect() {
    if (!(await this.load())) return error(404, "Room not found");
    this.makeRoomToWait(Date.now());
    if (openSockets(this.state).length >= MAX_CONNECTIONS) return error(503, "Too many connections");
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ openedAt: Date.now() });
    // A timer, not the alarm: setting an alarm is billed as a write.
    this.helloTimers.set(server, setTimeout(() => this.refuse(server, 4408, "No hello"), HELLO_TIMEOUT_MS));
    return new Response(null, { status: 101, webSocket: client });
  }

  // Connections that have not said who they are only compete with each other, and
  // the newest one wins: a phone says hello at once, so it is never the oldest for long.
  // The time check also covers timers lost while the room was asleep.
  makeRoomToWait(now) {
    const waiting = openSockets(this.state)
      .filter((ws) => !ws.deserializeAttachment()?.playerId)
      .sort((a, b) => (a.deserializeAttachment()?.openedAt ?? 0) - (b.deserializeAttachment()?.openedAt ?? 0));
    waiting.forEach((ws, index) => {
      const tooOld = now - (ws.deserializeAttachment()?.openedAt ?? 0) >= HELLO_TIMEOUT_MS;
      if (tooOld || waiting.length - index >= MAX_WAITING_CONNECTIONS) this.refuse(ws, 4408, "No hello");
    });
  }

  forgetTimer(ws) {
    clearTimeout(this.helloTimers.get(ws));
    this.helloTimers.delete(ws);
  }

  refuse(ws, code, reason) {
    this.forgetTimer(ws);
    closeSocket(ws, code, reason);
  }

  // The only message with any effect is the first one, which says who this is.
  async webSocketMessage(ws, message) {
    const attachment = ws.deserializeAttachment();
    if (attachment?.playerId || attachment?.closed) return;
    const hello = parseHello(message);
    if (!hello) return this.refuse(ws, 4401, "Invalid hello");
    const room = await this.load();
    if (ws.deserializeAttachment()?.closed) return;
    if (!room) return this.refuse(ws, 4404, "Room not found");
    const player = room.players.find((candidate) => candidate.token === hello.token);
    if (!player) return this.refuse(ws, 4401, "Invalid session");
    const now = Date.now();
    // Each time a seat goes away is a write, so a seat that keeps coming and going is turned away
    // for a while (the phone tries again by itself); so is any seat once the room has written all it may.
    if ((room.writes ?? 0) >= ROOM_WRITE_CAP) return this.refuse(ws, 4429, "Room limit reached");
    if (allowanceLeft(room.live?.reconnects?.[player.id], RECONNECTS, now) < 1) return this.refuse(ws, 4429, "Too many reconnections");

    this.forgetTimer(ws);
    const before = JSON.stringify(room);
    // Until now the alarm has only ever been for deleting the room.
    room.live ??= { away: {}, notices: [], expireAt: room.alarmAt };
    // The first one back must not find that everybody else has already timed out.
    // A time of 0 means that the player pressed leave.
    if (!anyOnline(survey(this.state, room, now))) {
      for (const other of room.players) {
        const at = room.live.away[other.id];
        if (other !== player && at !== 0 && !(at && now - at < PRESENCE_TOLERANCE_MS)) room.live.away[other.id] = now;
      }
    }
    // Online is told by the connection itself, so the time this seat last went away is not cleared
    // here (no write); the next time it goes away, that time is written anew. Pressing leave is undone.
    if (room.live.away[player.id] === 0) delete room.live.away[player.id];
    delete room.live.left?.[player.id];
    if (room.live.left && !Object.keys(room.live.left).length) delete room.live.left;
    dropEntry(room.live, "claims", player.id);
    const others = seatSockets(this.state, player.id)
      .sort((a, b) => a.deserializeAttachment().helloAt - b.deserializeAttachment().helloAt);
    ws.serializeAttachment({ playerId: player.id, helloAt: now });
    for (const old of others.slice(0, Math.max(0, others.length + 1 - MAX_SEAT_CONNECTIONS))) {
      closeSocket(old, 4000, "Replaced by a newer connection");
    }
    await this.save(room, { acted: false, before });
  }

  async webSocketClose(ws) {
    // Left unanswered, the phone's side would stay half closed.
    try { ws.close(1000); } catch { /* nobody there to answer */ }
    await this.dropped(ws);
  }

  async webSocketError(ws) {
    await this.dropped(ws);
  }

  async dropped(ws) {
    this.forgetTimer(ws);
    const attachment = ws.deserializeAttachment();
    const seenAt = attachment?.playerId ? lastSeen(this.state, ws) : 0;
    ws.serializeAttachment({ closed: true });
    if (!attachment?.playerId) return;
    const room = await this.load();
    if (!room?.live) return;
    const before = JSON.stringify(room);
    const { playerId } = attachment;
    if (room.players.some((player) => player.id === playerId) && !seatSockets(this.state, playerId).length) {
      // A connection that had already gone silent was gone from then on. Offline is 2 minutes after
      // this, the last leaving, so it is always written; it uses up one of the seat's reconnections.
      const now = Date.now();
      room.live.away[playerId] = now - seenAt > SILENT_MS ? seenAt : now;
      room.live.reconnects = { ...room.live.reconnects, [playerId]: useAllowance(room.live.reconnects?.[playerId], RECONNECTS, now) ?? { left: 0, at: now } };
    }
    await this.save(room, { acted: false, before });
  }

  async destroy() {
    for (const ws of openSockets(this.state)) this.refuse(ws, 4404, "Room not found");
    await this.storage.deleteAlarm();
    await this.storage.deleteAll();
  }

  // join, ready, create, leave, kick and the game actions must read the request body before
  // load(): any await on something other than storage between load() and put()
  // lets another request interleave and overwrite the room.
  async create(request) {
    const { roomCode: code, hostName, hostId, hostToken, table } = await request.json();
    if (await this.load()) return error(409, "Room code collision");
    const room = {
      roomCode: code,
      phase: "lobby",
      table,
      createdAt: Date.now(),
      players: [{ id: hostId, name: hostName, ready: false, isHost: true, token: hostToken }],
    };
    await this.save(room);
    return Response.json(publicRoom(room), { status: 201 });
  }

  async join(request) {
    const { name, id, token, source } = await request.json();
    const room = await this.load();
    if (!room) return error(404, "Room not found");
    if (room.phase !== "lobby") return error(409, "Game already started");
    if (room.players.length >= MAX_PLAYERS) return error(409, "Room is full");
    if (room.players.some((player) => nameKey(player.name) === nameKey(name))) {
      return error(409, "Name already in use");
    }
    const newcomer = { id, name, ready: false, isHost: false, token };
    // Somebody who left this lobby and joins again from the same place keeps what they had used up.
    const carried = source ? room.departed?.[source] : null;
    if (source) newcomer.source = source;
    const spot = placed(room) ? freeSpot(room) : null;
    if (spot) {
      // Where nobody is in the way, taking its turn by the angle.
      Object.assign(newcomer, spot);
      const after = room.players.findIndex((player) => byAngle(player, newcomer) > 0);
      room.players.splice(after < 0 ? room.players.length : after, 0, newcomer);
    } else {
      // No clear place anywhere: the table goes back to the usual ring, in the same turn order.
      if (placed(room)) for (const player of room.players) { delete player.x; delete player.y; }
      room.players.push(newcomer);
    }
    if (room.live) room.live.away[id] = Date.now();
    if (carried) {
      if (carried.budget) room.budgets = { ...room.budgets, [id]: carried.budget };
      if (carried.reconnects && room.live) room.live.reconnects = { ...room.live.reconnects, [id]: carried.reconnects };
      delete room.departed[source];
      if (!Object.keys(room.departed).length) delete room.departed;
    }
    await this.save(room, { join: true });
    return Response.json({ ...publicRoom(room), playerId: id, token }, { status: 201 });
  }

  async ready(request) {
    let body;
    let malformed = false;
    try { body = await request.json(); } catch { malformed = true; }
    const room = await this.load();
    if (!room) return error(404, "Room not found");
    if (room.phase !== "lobby") return error(409, "Game already started");
    const player = room.players.find((candidate) => candidate.token === tokenFor(request));
    if (!player) return error(401, "Invalid session");
    if (malformed) return error(400, "Invalid JSON");
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.ready !== "boolean") {
      return error(400, "ready must be a boolean");
    }
    player.ready = body.ready;
    this.seen(room, player);
    await this.save(room, { seat: player.id });
    return Response.json(publicRoom(room));
  }

  async start(request) {
    const room = await this.load();
    if (!room) return error(404, "Room not found");
    const player = room.players.find((candidate) => candidate.token === tokenFor(request));
    if (!player) return error(401, "Invalid session");
    if (!player.isHost) return error(403, "Only the host can start the game");
    if (room.phase !== "lobby") return error(409, "Game already started");
    if (room.players.length < MIN_PLAYERS || room.players.length > MAX_PLAYERS) {
      return error(409, `Game requires ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
    }
    if (room.players.some((candidate) => !candidate.ready)) return error(409, "All players must be ready");
    const rules = resolveRules(room.players.length, room.rules);
    const { ids, problem } = roleList(room.players.length, rules.roles);
    if (problem) return error(409, "The roles do not fit the players");
    const lancelot = rules.roles.includes("lancelot") ? rules.lancelot : null;
    const roles = deal(ids, lancelot ?? 1);
    const bySeat = new Map(roles.map((role) => [role.seat, role]));
    room.players.forEach((player, index) => { player.role = bySeat.get(index + 1); });
    room.phase = "playing";
    const seatRoles = room.players.map((player) => player.role.id);
    room.game = newGame(seatRoles, randomBelow(seatRoles.length) + 1, room.nextStep, {
      lady: rules.lady, lancelot, deck: lancelot ? shuffle(LOYALTY_DECK) : null,
    });
    room.game.setup = { roles: roleSummary(ids), lady: rules.lady, lancelot };
    // Tells this game from any other in the room, for what a phone keeps about one game (notes).
    room.game.id = crypto.randomUUID();
    room.stepAt = Date.now();
    this.seen(room, player);
    await this.save(room);
    return Response.json(publicRoom(room));
  }

  // The host picks the roles and rules in the lobby; whether they fit is judged at the start,
  // as players may still come and go.
  async setRules(request) {
    const { refusal, room, player, body } = await this.member(request);
    if (refusal) return refusal;
    const problem = rulesProblem(body);
    if (problem) return error(400, problem);
    if (!player.isHost) return error(403, "Only the host can change the rules");
    if (room.phase !== "lobby") return error(409, "Game already started");
    room.rules = {
      roles: body.roles === null ? null : OPTIONAL_ROLES.filter((id) => body.roles.includes(id)),
      lady: body.lady,
      lancelot: body.lancelot,
    };
    this.seen(room, player);
    await this.save(room, { seat: player.id });
    return Response.json(publicRoom(room));
  }

  async me(request) {
    const room = await this.load();
    if (!room) return error(404, "Room not found");
    const player = room.players.find((candidate) => candidate.token === tokenFor(request));
    if (!player) return error(401, "Invalid session");
    return Response.json(playerView(room, player));
  }

  async act(request, type) {
    let body;
    try { body = await request.json(); } catch { /* left undefined, answered after the session check */ }
    const room = await this.load();
    if (!room) return error(404, "Room not found");
    const player = room.players.find((candidate) => candidate.token === tokenFor(request));
    if (!player) return error(401, "Invalid session");
    const problem = bodyProblem(type, body);
    if (problem) return error(400, problem);
    if (!room.game) return error(409, "No game in progress");
    if (type === "abort" || type === "rematch") {
      if (!player.isHost) return error(403, `Only the host can ${type} the game`);
      if (body.step !== room.game.step) return error(409, "The game has moved on");
      const over = room.game.stage === "over";
      if (type === "abort" && over) return error(409, "The game is already over");
      if (type === "rematch" && !over) return error(409, "The game is not over yet");
      if (type === "abort") addNotice(room, "aborted", player.name, Date.now());
      returnToLobby(room);
    } else if (type === "skip") {
      if (body.step !== room.game.step) return error(409, "The game has moved on");
      if (room.game.stage === "over") return error(409, "The game is already over");
      // The answer must not depend on whose turn it is.
      const now = Date.now();
      if (now < skipTimes(room)[player.isHost ? "host" : "anyone"]) return error(409, "Too early to skip");
      addNotice(room, "skipped", player.name, now, { stage: room.game.stage });
      skipStep(room, survey(this.state, room, now), now);
    } else {
      try {
        moveOn(room, applyAction(room.game, gameAction(type, room.players.indexOf(player) + 1, body)), Date.now());
      } catch (cause) {
        if (cause instanceof RuleError) return error(cause.status, cause.message);
        throw cause;
      }
    }
    this.seen(room, player);
    await this.save(room);
    return Response.json(playerView(room, player));
  }

  // The checks that leave and kick share, in the order the actions make them.
  async member(request) {
    let body;
    try { body = await request.json(); } catch { /* left undefined, answered after the session check */ }
    const room = await this.load();
    if (!room) return { refusal: error(404, "Room not found") };
    const player = room.players.find((candidate) => candidate.token === tokenFor(request));
    if (!player) return { refusal: error(401, "Invalid session") };
    const problem = objectProblem(body);
    if (problem) return { refusal: error(400, problem) };
    return { room, player, body };
  }

  closeSeat(player) {
    for (const ws of seatSockets(this.state, player.id)) closeSocket(ws, 4000, "Left the room");
  }

  removePlayer(room, player) {
    room.players.splice(room.players.indexOf(player), 1);
    delete room.live?.away[player.id];
    delete room.live?.left?.[player.id];
    dropEntry(room.live, "transfers", player.id);
    dropEntry(room.live, "claims", player.id);
    // What the seat had used up stays with where it joined from, for as long as the room lasts.
    const budget = room.budgets?.[player.id];
    const reconnects = room.live?.reconnects?.[player.id];
    if (player.source && (budget || reconnects)) room.departed = { ...room.departed, [player.source]: { budget, reconnects } };
    dropEntry(room.live, "reconnects", player.id);
    if (room.budgets) delete room.budgets[player.id];
    for (const claim of Object.values(room.live?.claims ?? {})) {
      claim.approvals = claim.approvals.filter((id) => id !== player.id);
    }
  }

  // A code for moving the caller's seat to another phone.
  async transfer(request) {
    const { refusal, room, player } = await this.member(request);
    if (refusal) return refusal;
    const now = Date.now();
    // Everybody starts as just seen: a room played over HTTP only must not turn
    // out to be full of offline players because one of them changes phones.
    room.live ??= {
      away: Object.fromEntries(room.players.map(({ id }) => [id, now])), notices: [], expireAt: room.alarmAt,
    };
    const code = opaqueToken();
    const until = now + TAKEOVER_MS;
    room.live.transfers = { ...room.live.transfers, [player.id]: { code, until } };
    this.seen(room, player);
    await this.save(room, { seat: player.id });
    return Response.json({ code, expiresAt: until });
  }

  // For a phone that has no session yet.
  async claim(request) {
    let body;
    try { body = await request.json(); } catch { /* left undefined, answered after the room check */ }
    const room = await this.load();
    if (!room) return error(404, "Room not found");
    const problem = objectProblem(body);
    if (problem) return error(400, problem);
    if (Object.hasOwn(body, "code")) return this.claimByCode(room, body.code);
    if (Object.hasOwn(body, "playerId")) return this.claimSeat(request, room, body.playerId);
    if (Object.hasOwn(body, "claim") || Object.hasOwn(body, "key")) return this.collect(room, body.claim, body.key);
    return error(400, "Invalid request body");
  }

  // Asking for an empty seat takes no session, so it does not keep the room.
  async claimSeat(request, room, playerId) {
    if (typeof playerId !== "string") return error(400, "playerId must be a string");
    const token = tokenFor(request);
    if (room.players.some((candidate) => candidate.token === token)) return error(409, "You already have a seat");
    const player = room.players.find((candidate) => candidate.id === playerId);
    if (!player) return error(404, "No such player");
    const now = Date.now();
    if (!room.live || survey(this.state, room, now)[room.players.indexOf(player)].status !== "offline") {
      return error(409, "Player is not offline");
    }
    if (room.live.claims?.[player.id]?.until > now) return error(409, "Somebody is already claiming this seat");
    const before = JSON.stringify(room);
    const claim = {
      id: crypto.randomUUID(),
      key: opaqueToken(),
      check: String(randomBelow(10_000)).padStart(4, "0"),
      approvals: [],
      until: now + TAKEOVER_MS,
    };
    room.live.claims = { ...room.live.claims, [player.id]: claim };
    await this.save(room, { acted: false, before, capped: true });
    return Response.json({
      claim: claim.id, key: claim.key, check: claim.check, approvals: 0, needed: APPROVALS_NEEDED,
      expiresAt: claim.until,
    }, { status: 202 });
  }

  // The claim that has not lapsed and passes the test, with the seat it is for.
  findClaim(room, accepts) {
    const now = Date.now();
    for (const player of room.players) {
      const claim = room.live?.claims?.[player.id];
      if (claim && claim.until > now && accepts(claim)) return { player, claim };
    }
    return null;
  }

  async approve(request) {
    const { refusal, room, player, body } = await this.member(request);
    if (refusal) return refusal;
    if (typeof body.claim !== "string") return error(400, "claim must be a string");
    const found = this.findClaim(room, (claim) => claim.id === body.claim);
    if (!found) return error(404, "No such claim");
    if (found.player === player) return error(403, "You cannot approve your own seat");
    if (survey(this.state, room, Date.now())[room.players.indexOf(player)].status !== "online") {
      return error(409, "Only a connected player can approve");
    }
    if (!found.claim.approvals.includes(player.id)) found.claim.approvals.push(player.id);
    this.seen(room, player);
    await this.save(room, { capped: false });
    return Response.json(playerView(room, player));
  }

  // The requester asks whether the seat is theirs yet.
  async collect(room, id, key) {
    const found = this.findClaim(room, (claim) => claim.id === id && claim.key === key);
    const refusal = () => error(403, "Invalid claim");
    if (!found) return refusal();
    const { player, claim } = found;
    const approvers = claim.approvals
      .map((approver) => room.players.find((candidate) => candidate.id === approver))
      .filter((approver) => approver && approver !== player);
    if (approvers.length < APPROVALS_NEEDED) {
      return Response.json(
        { approvals: approvers.length, needed: APPROVALS_NEEDED, expiresAt: claim.until }, { status: 202 },
      );
    }
    // A silent connection can come back with a ping, which cancels nothing.
    if (survey(this.state, room, Date.now())[room.players.indexOf(player)].status === "online") {
      const before = JSON.stringify(room);
      dropEntry(room.live, "claims", player.id);
      await this.save(room, { acted: false, before, capped: true });
      return refusal();
    }
    return this.handOver(room, player, approvers.map((approver) => approver.name));
  }

  claimByCode(room, code) {
    const now = Date.now();
    const player = room.players.find(({ id }) => {
      const offer = room.live?.transfers?.[id];
      return offer && offer.until > now && offer.code === code;
    });
    // One answer for every way of failing.
    if (!player) return error(403, "Invalid code");
    return this.handOver(room, player, []);
  }

  // Gives the seat a new session; whatever held the old one is shut out.
  async handOver(room, player, by) {
    const now = Date.now();
    player.token = opaqueToken();
    // A socket closed here is marked, so its closing does not move the time below.
    for (const ws of seatSockets(this.state, player.id)) closeSocket(ws, 4001, "Seat moved");
    room.live.away[player.id] = now;
    delete room.live.left?.[player.id];
    dropEntry(room.live, "transfers", player.id);
    dropEntry(room.live, "claims", player.id);
    addNotice(room, "seat-moved", player.name, now, { by });
    await this.save(room, { capped: false });
    return Response.json({ ...playerView(room, player), token: player.token });
  }

  // In the lobby the seat is given up. In a game it is kept, and connecting
  // again brings the player back.
  async leave(request) {
    const { refusal, room, player } = await this.member(request);
    if (refusal) return refusal;
    const now = Date.now();
    // Leaving a game twice changes nothing more.
    if (room.phase !== "lobby" && room.live?.away[player.id] === 0 && room.live.left?.[player.id]) return Response.json({});
    if (room.phase !== "lobby") {
      if (room.live) {
        dropEntry(room.live, "claims", player.id);
        room.live.away[player.id] = 0;
        room.live.left = { ...room.live.left, [player.id]: now };
        // Leaving counts as going away: it uses up one of the seat's reconnections, so that coming
        // back and leaving over and over is held to them. Leaving itself is never refused.
        room.live.reconnects = { ...room.live.reconnects, [player.id]: useAllowance(room.live.reconnects?.[player.id], RECONNECTS, now) ?? { left: 0, at: now } };
        addNotice(room, "left", player.name, now);
      }
    } else if (room.players.length === 1) {
      this.closeSeat(player);
      await this.destroy();
      return Response.json({});
    } else {
      const index = room.players.indexOf(player);
      let heir;
      if (player.isHost) {
        const online = nextOnline(survey(this.state, room, now), index);
        heir = room.players[online >= 0 ? online : (index + 1) % room.players.length];
      }
      this.removePlayer(room, player);
      addNotice(room, "left", player.name, now);
      if (heir) makeHost(room, room.players.indexOf(heir), now);
    }
    // Leaving is never refused for want of an allowance. The seat's connections no longer count
    // while the leaving is worked out (so an offline leader is passed over at once), but they are
    // closed only once it is stored: if storing fails, they are as they were.
    const sockets = seatSockets(this.state, player.id);
    const attachments = sockets.map((ws) => ws.deserializeAttachment());
    for (const ws of sockets) ws.serializeAttachment({ closed: true });
    try {
      await this.save(room, { capped: false });
    } catch (cause) {
      sockets.forEach((ws, index) => ws.serializeAttachment(attachments[index]));
      throw cause;
    }
    for (const ws of sockets) closeSocket(ws, 4000, "Left the room");
    return Response.json({});
  }

  async kick(request) {
    const { refusal, room, player, body } = await this.member(request);
    if (refusal) return refusal;
    if (typeof body.playerId !== "string") return error(400, "playerId must be a string");
    if (!player.isHost) return error(403, "Only the host can remove a player");
    if (room.phase !== "lobby") return error(409, "Game already started");
    const target = room.players.find((candidate) => candidate.id === body.playerId);
    if (!target) return error(409, "No such player");
    if (target === player) return error(409, "Cannot remove yourself");
    // A room nobody has connected to cannot tell who is gone.
    const now = Date.now();
    if (!room.live || survey(this.state, room, now)[room.players.indexOf(target)].status !== "offline") {
      return error(409, "Player is not offline");
    }
    this.closeSeat(target);
    this.removePlayer(room, target);
    addNotice(room, "kicked", target.name, now);
    this.seen(room, player);
    await this.save(room, { seat: player.id });
    return Response.json(playerView(room, player));
  }

  // The host puts the players in the order they really sit, before a game.
  async seats(request) {
    const { refusal, room, player, body } = await this.member(request);
    if (refusal) return refusal;
    if (!player.isHost) return error(403, "Only the host can change the seats");
    if (room.phase !== "lobby") return error(409, "Game already started");
    const { order } = body;
    const byId = new Map(room.players.map((candidate) => [candidate.id, candidate]));
    if (!Array.isArray(order) || order.length !== byId.size || new Set(order).size !== order.length
      || !order.every((id) => typeof id === "string" && byId.has(id))) {
      return error(400, "order must list every player exactly once");
    }
    const { spots } = body;
    if (spots !== undefined && !seatSpots(spots, order.length)) {
      return error(400, "spots must give every seat its own place in the table box, x and y from 0 to 1");
    }
    // Without places, people move between the places there are. Turns then go by the angle.
    const places = spots ? spots.map(([x, y]) => ({ x, y })) : placed(room) ? room.players.map(({ x, y }) => ({ x, y })) : null;
    const next = order.map((id, index) => ({ player: byId.get(id), ...(places ? places[index] : {}) }));
    if (places) next.sort((a, b) => byAngle({ ...a, id: a.player.id }, { ...b, id: b.player.id }));
    if (next.some((item, index) => item.player !== room.players[index] || (places && (item.x !== item.player.x || item.y !== item.player.y)))) {
      // Whoever now comes at another turn says again that they are ready.
      next.forEach((item, index) => {
        if (item.player !== room.players[index]) item.player.ready = false;
        if (places) Object.assign(item.player, { x: item.x, y: item.y });
      });
      room.players = next.map((item) => item.player);
      addNotice(room, "seats-changed", player.name, Date.now());
    }
    this.seen(room, player);
    await this.save(room, { seat: player.id });
    return Response.json(playerView(room, player));
  }

  async getState() {
    const room = await this.load();
    if (!room) return error(404, "Room not found");
    return Response.json(publicRoom(room));
  }

  async alarm() {
    const room = await this.load();
    if (!room?.live?.checking || Date.now() >= room.live.expireAt) return this.destroy();
    const before = JSON.stringify(room);
    delete room.alarmAt;
    await this.save(room, { acted: false, before });
  }
}

// Where a request comes from, kept in the room only as a short hash of its source key.
async function sourceHash(request) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sourceKey(request.headers.get("CF-Connecting-IP"))));
  return Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Asks the source's own Limiter whether this request is one too many: one more Durable Object
// request for each limited request. If the limiter cannot be asked, joining and connecting go
// through (each room's own allowances still hold them), but making a room does not: nothing else
// limits that, so the answer is null and the caller refuses.
async function overLimit(env, limit, request) {
  const key = sourceKey(request.headers.get("CF-Connecting-IP"));
  try {
    const response = await env.LIMITER.get(env.LIMITER.idFromName(key)).fetch(`https://limiter.internal/${limit}`);
    const { success } = await response.json();
    return success === false;
  } catch (cause) {
    console.error(cause);
    return limit === "create" ? null : false;
  }
}

// Handles a request whose origin is already trusted. CORS and cache headers are
// added by the caller, so nothing in here has to set them.
async function route(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Max-Age": "7200" } });
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/rooms")) return error(404, "Not found");

  if (url.pathname === "/api/rooms" && request.method === "POST") {
    const over = await overLimit(env, "create", request);
    if (over === null) return error(503, "Cannot make a room right now, try again shortly");
    if (over) return error(429, "Too many requests");
    const text = await readText(request);
    if (text === null) return tooLarge();
    let body;
    try { body = JSON.parse(text); } catch { return error(400, "Invalid JSON"); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return error(400, "Invalid request body");
    const hostName = cleanName(body.hostName);
    if (!hostName) return error(400, "Host name must be 1 to 24 characters");
    // Chosen once, when the room is made; nothing later changes it.
    const table = body.table === undefined ? "round" : body.table;
    if (!TABLES.includes(table)) return error(400, "table must be round or square");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = roomCode();
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const hostId = crypto.randomUUID();
      const hostToken = opaqueToken();
      const response = await stub.fetch(jsonRequest("/internal/create", { roomCode: code, hostName, hostId, hostToken, table }));
      if (response.status === 409) continue;
      if (!response.ok) return response;
      const publicData = await response.json();
      return Response.json({ ...publicData, playerId: hostId, token: hostToken }, { status: 201 });
    }
    return error(503, "Unable to allocate a room");
  }

  const match = url.pathname.match(/^\/api\/rooms\/([A-HJ-NP-Za-hj-np-z2-9]{8})(?:\/(join|ready|start|me|ws|team|vote|quest|assassinate|lady|abort|rematch|skip|leave|kick|seats|rules|transfer|claim|claim\/approve))?$/);
  if (!match) return error(404, "Not found");
  const [, rawCode, action] = match;
  const code = rawCode.toUpperCase();
  const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
  if (action === "ws" && request.method === "GET") {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return error(426, "Expected a WebSocket upgrade");
    // Opening a connection needs no session either, so it gets its own limit.
    if (await overLimit(env, "ws", request)) return error(429, "Too many requests");
    return stub.fetch(new Request("https://room.internal/ws", { headers: { Upgrade: "websocket" } }));
  }
  if (action === "join" && request.method === "POST") {
    if (await overLimit(env, "join", request)) return error(429, "Too many requests");
    const text = await readText(request);
    if (text === null) return tooLarge();
    let body;
    try { body = JSON.parse(text); } catch { return error(400, "Invalid JSON"); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return error(400, "Invalid request body");
    const name = cleanName(body.name);
    if (!name) return error(400, "Name must be 1 to 24 characters");
    return stub.fetch(jsonRequest("/join", { name, id: crypto.randomUUID(), token: opaqueToken(), source: await sourceHash(request) }));
  }
  if (action === "ready" && request.method === "POST") {
    // Ready can be sent again and again, so it is limited like joining.
    if (await overLimit(env, "join", request)) return error(429, "Too many requests");
    const text = await readText(request);
    if (text === null) return tooLarge();
    let body;
    try { body = JSON.parse(text); } catch { return error(400, "Invalid JSON"); }
    return stub.fetch(jsonRequest("/ready", body, tokenFor(request)));
  }
  if (action === "start" && request.method === "POST") {
    return stub.fetch(new Request("https://room.internal/start", {
      method: "POST", headers: { Authorization: request.headers.get("Authorization") || "" }, body: "{}",
    }));
  }
  if (action === "me" && request.method === "GET") {
    return stub.fetch(new Request("https://room.internal/me", {
      headers: { Authorization: request.headers.get("Authorization") || "" },
    }));
  }
  if ((Object.hasOwn(ACTION_FIELDS, action ?? "") || ["leave", "kick", "seats", "rules", "transfer", "claim", "claim/approve"].includes(action))
    && request.method === "POST") {
    // A claim needs no session, so it is limited like joining; so is moving everybody around, and
    // so are the lobby changes that can be sent again and again (rules, phone-change codes, leaving).
    if (["claim", "seats", "rules", "transfer", "leave"].includes(action) && await overLimit(env, "join", request)) {
      return error(429, "Too many requests");
    }
    // The text goes on unparsed: the room answers 404 and 401 before it judges the content.
    const text = await readText(request);
    if (text === null) return tooLarge();
    return stub.fetch(new Request(`https://room.internal/${action}`, {
      method: "POST", headers: { Authorization: request.headers.get("Authorization") || "" }, body: text,
    }));
  }
  if (!action && request.method === "GET") return stub.fetch("https://room.internal/state");
  return error(405, "Method not allowed");
}

export default {
  async fetch(request, env) {
    const allowedOrigins = env.ALLOWED_ORIGINS.split(",").map((origin) => origin.trim());
    const origin = request.headers.get("Origin");
    if (!origin || !allowedOrigins.includes(origin)) return error(403, "Origin not allowed");

    let response;
    try {
      response = await route(request, env);
    } catch (cause) {
      console.error(cause);
      response = error(500, "Internal error");
    }
    // Rebuilding an upgrade response would lose its socket.
    if (response.status === 101) return response;
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    headers.set("Vary", "Origin");
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  },
};
