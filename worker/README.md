# Avalon multiplayer Worker

Initial backend vertical slice for private rooms. The frontend remains on GitHub Pages; the Worker uses one SQLite-backed Durable Object per room.

## Local development

```sh
cd worker
npm ci
npm test
npm run dev
```

`npm run dev` passes `--var ALLOWED_ORIGINS:http://localhost:3000`, so the local Worker accepts the local frontend (and only that origin). No `.dev.vars` or `.env` file is needed.

No Cloudflare account binding or remote resource is needed for the tests. `wrangler deploy --dry-run` validates the bundle without publishing. Deploying for real is a separate, explicitly approved operation.

## Current API

All API responses are `Cache-Control: no-store`. Requests must include the configured exact `Origin`.

- `POST /api/rooms` with `{"hostName":"..."}` creates an eight-character room and makes the creator its first player. Response includes a bearer session token; keep it client-side only.
- `POST /api/rooms/:code/join` with `{"name":"..."}` joins during lobby and returns that player's session token.
- `GET /api/rooms/:code` returns public lobby/game state only.
- `POST /api/rooms/:code/ready` with `Authorization: Bearer <token>` and `{"ready":true|false}` updates the caller's lobby readiness.
- `POST /api/rooms/:code/start` with `Authorization: Bearer <token>` starts a 5–10 player game only when every player is ready; only the host can start.
- `GET /api/rooms/:code/me` with the session token returns only that player's assigned role, knowledge hint and view of the game.

### Game actions

All are `POST` with `Authorization: Bearer <token>`. The acting seat comes from the token; seats are numbered from 1 in joining order. `step` must be the `game.step` the client last saw. A success answers `200` with the same body as `/me`.

| Path | Body | Who |
| --- | --- | --- |
| `/api/rooms/:code/team` | `{"step":n,"seats":[...]}` | the leader |
| `/api/rooms/:code/vote` | `{"step":n,"approve":true\|false}` | everyone |
| `/api/rooms/:code/quest` | `{"step":n,"success":true\|false}` | team members; only evil players may send `false` |
| `/api/rooms/:code/assassinate` | `{"step":n,"seat":target}` | the assassin |
| `/api/rooms/:code/abort` | `{"step":n}` | the host, before the game is over; roles are not revealed |
| `/api/rooms/:code/rematch` | `{"step":n}` | the host, after the game is over |
| `/api/rooms/:code/skip` | `{"step":n}` | the host once the step is 3 minutes old, anyone once it is 6 minutes old |

`abort` and `rematch` return the same players to the lobby, not ready, and delete their roles and the game. `step` keeps counting up across games in a room.

Errors are `{"error":"..."}`, checked in this order: `404` no such room, `401` bad session, `400` bad content, `409` no game in progress, then `403` (not allowed to do this), `400` (impossible team or target) or `409` (stale `step`, wrong stage, already sent).

### `game` in `/me`

`null` in the lobby. During and after a game:

| Field | Content |
| --- | --- |
| `step`, `stage`, `quest`, `leader`, `rejects` | `stage` is `team`, `vote`, `quest`, `assassin` or `over`; `rejects` is 0 to 4, and 5 when rejections ended the game |
| `teamSize`, `failsNeeded` | players on the current quest, and fail cards needed to fail it |
| `team` | seats once proposed, otherwise `null` |
| `voted`, `played` | seats that have voted or played a card, ascending, without what they sent |
| `myVote`, `myCard` | what the caller sent in this step, or `null` |
| `history`, `results` | settled votes (who voted what) and quest results (counts only) |
| `canAssassinate` | `true` only for whoever is to name Merlin: the assassin, or the evil player who has taken over |
| `ended` | `null`, or `{winner, reason, target}` |
| `roles` | role ids by seat once the game is over, otherwise `null` |

### Leaving and removing players

Both are `POST` with `Authorization: Bearer <token>`, checked in the order `404`, `401`, `400`, then `403` or `409`.

- `/api/rooms/:code/leave` with `{}` answers `{}`. In the lobby the seat is removed and the token stops working; a leaving host passes the role to the next online seat, or else the next seat; the room is deleted with its last player. During or after a game the player counts as offline at once but keeps the seat and token, and connecting again brings them back.
- `/api/rooms/:code/kick` with `{"playerId":"..."}` removes an offline player. Host only, lobby only, not oneself. Answers with the same body as `/me`. A room nobody has ever connected to has no presence information, so nobody counts as offline there.

### Moving to another phone

With the old phone at hand:

- `/api/rooms/:code/transfer` with the session token and `{}` answers `{code, expiresAt}`. The code works once, for 2 minutes, in the lobby and during a game; asking again replaces it.
- The new phone sends `POST /api/rooms/:code/claim` with `{"code":"..."}` and no token, and gets the body of `/me` plus its new `token`. Every code that will not do gets the same `403`.

Without the old phone, for a seat that is `offline`:

1. `claim` with `{"playerId":"..."}` and no token answers `202 {claim, key, check, approvals: 0, needed: 2, expiresAt}`. `key` goes to the requester only. `check` is a 4 digit number to read out, so that nobody approves someone else's request. `404` no such player; `409` if the seat is `online` or `away`, already has a pending claim (one per seat, 2 minutes), or the request carries a token of this room.
2. Two connected players each send `/api/rooms/:code/claim/approve` with their token and `{"claim":"..."}`, and get the body of `/me`. `403` for the claimed seat, `409` without a connection, `404` for a claim that is gone. Approving twice counts once.
3. The requester polls `claim` with `{"claim":"...","key":"..."}`: `202 {approvals, needed, expiresAt}` until there are enough, then `200` with the body of `/me` plus the new `token`. It is `403` if the claim is gone or the key is wrong, and also if the seat turns out to be connected again.

A claim is cancelled when the player connects, does anything with their token that succeeds (reading does not count), leaves or is removed.

Either way the seat keeps its role, readiness, votes and host status. The old token stops working, its connections close with `4001`, any other code or claim for the seat is void, and the new phone has 2 minutes to connect. `claim` is rate limited like joining.

`transfer`, `approve` and a completed move count as actions for keeping the room; asking for a seat and polling do not. `transfer` in a room nobody has connected to starts keeping presence, with everybody counted as just seen: 2 minutes later, players who have neither connected nor acted since are `offline`.

### Live updates

`GET /api/rooms/:code/ws` with a WebSocket upgrade and an allowed `Origin`. Failures: `403` origin, `426` no upgrade, `429` more than 60 connections a minute from one source, `404` no such room, `503` when the room already has 50 connections. A room keeps at most 20 connections that have not said hello yet; opening one more closes the oldest of them with `4408`, so seats that have said hello are never pushed out.

The first message must be `{"type":"hello","token":"..."}` (at most 4096 bytes), within 10 seconds. Later messages are ignored. The client should send the text `ping` at least every 30 seconds and gets `pong`; a connection silent for 60 seconds counts as gone. A seat may hold 3 connections; a fourth closes the oldest.

| Close code | Meaning |
| --- | --- |
| `4000` | replaced by a newer connection, or the player left or was removed |
| `4001` | the seat moved to another phone |
| `4401` | bad `hello` or session |
| `4404` | the room is gone |
| `4408` | no `hello` in time |

After `hello`, and on every change, each connection receives:

```json
{"type":"state","now":0,"state":{},"live":{"presence":["online"],"skip":null,"notices":[],"claims":[]}}
```

| Field | Content |
| --- | --- |
| `now` | server time in milliseconds |
| `state` | the same body as this player's `/me` |
| `live.presence` | by seat: `online`, `away` (no connection for under 2 minutes) or `offline` (2 minutes or more, or pressed leave) |
| `live.skip` | `null` without a running game, otherwise `{host, anyone}`: when `skip` opens to each |
| `live.notices` | the last 20, oldest first: `{at, type, name}`. Types are `host-changed`, `leader-skipped`, `left`, `kicked`, `aborted`, `skipped` and `seat-moved`; `skipped` also has the `stage`, and `seat-moved` has `by`, the names of those who approved (`[]` for a code) |
| `live.claims` | pending requests for a seat: `{id, name, check, approvals, until}`, where `approvals` lists names |

### Absent players

This happens only while at least one player is online.

| Waiting for | What happens |
| --- | --- |
| an offline host | the next online seat becomes host, and stays host |
| an offline leader | the next online seat leads; this is not a rejection |
| only offline voters | the votes cast decide; none at all is a rejection |
| an offline team member's card | a success is played |
| an offline assassin | an online evil player takes over, in the order assassin, Mordred, Morgana, Oberon |
| no evil player online or away | good wins 5 minutes after the last one turned offline, or after the assassination began if that is later |

`skip` moves on a step whose players are online but not acting, in the same ways: the lead passes (to the next seat if nobody else is online), the vote is settled, missing cards count as success. In the assassination another online evil player takes over, a skipped player gets no further turn, and good wins if nobody can.

A change of assassin is not announced: apart from `canAssassinate` for the two players concerned, nothing differs. Whoever takes over may not name themselves or anyone their own role already knows to be evil; naming another evil player is a miss.

### Storage and limits

Role assignments, the game and session tokens are stored only in the room Durable Object. Public state and the `start` response never include role or game data. Which player played which quest card is not kept after the quest settles.

A room is deleted 6 hours after the last action (create, join, ready, start, leave, kick, a game action including skip, transfer, approve or a completed move), and at the latest 24 hours after it was created. Reading, connecting, disconnecting and pings do not count. The timer is only pushed later in steps of 10 minutes (so a room may go up to 10 minutes before the 6 hours), and moved earlier at once when the 24 hour cap brings it forward. While somebody is online the room's single alarm is also used to notice absences; when the last one disconnects, an alarm already set to look again is left to ring, and only then is the room set to be forgotten.

Writes are kept down on purpose (each `put` and each `setAlarm` is a billed row):

- A request that changes nothing (the same `ready`, the same `rules`, leaving a game twice) writes nothing. For a seat without a live connection, the time it was last seen over HTTP is not rewritten within 60 seconds (this is not the time it went away, which is always written).
- Offline is always 2 minutes after the last time a seat went away: every leaving is written. Connecting writes nothing for the seat itself (online comes from the connection). Each leaving, and each press of leave during a game, uses up one of the seat's reconnections, 20 at once and then one a minute; past that, a hello is answered by closing with `4429` and the phone tries again by itself a little later.
- Each seat has its own allowance of lobby changes (`ready`, `rules`, `seats`, `kick`, `transfer`): 60 at once, then one every 30 seconds. Past it they get `429` with `{"error":"Too many changes from this seat"}` and nothing is written; nobody else's changes are held up. Joining draws on the room's allowance of joins (30, then one a minute; `{"error":"Too many joins in this room"}`). Somebody who leaves the lobby and joins again from the same source keeps what their seat had used up; the room keeps only a short hash of the source for this.
- A room writes at most 10,000 times in its life (at most 24 hours). Past that every change, game actions included, gets `429` with `{"error":"This room has made all the changes it can"}`, and hellos are closed with `4429`.
- Leaving, approving somebody's return and completing a phone change are never refused for an allowance. Leaving closes the seat's connections only once it is stored.

Presence and notices are stored only once somebody has connected or asked for a transfer code. Codes and claims that have lapsed are dropped the next time the room is saved.

Request bodies over 4096 bytes get `413` with `{"error":"Request body too large"}`. Preflight responses carry `Access-Control-Max-Age: 7200`.

Frontend integration is not implemented yet.

Room codes in URLs are case-insensitive; responses always use uppercase.

Creating and joining rooms are rate limited per source by the worker itself: 10 creations, 60 joins (`claim`, `seats`, `ready`, `rules`, `transfer` and `leave` requests included) and, separately, 60 WebSocket connections in any 60 seconds. Exceeding a limit returns `429` with `{"error":"Too many requests"}`. The source is `CF-Connecting-IP`: an IPv4 address as it is, an IPv6 address by its /64.

The counts are kept by a `Limiter` Durable Object per source (`LIMITER` binding). The object is evicted after a quiet spell of about ten seconds and loses its memory, so it also saves what it has counted to its storage: after every room let through (one row per room, so the room limit holds exactly) and after every 10 joins or connections let through (one row per ten, so after an eviction a source gets at most 9 more than its limit in a minute). A refused request writes nothing. Each limited request costs one more Durable Object request. If the limiter cannot be asked, joining and connecting go through (the rooms' own allowances still hold them), but making a room is refused with `503` `{"error":"Cannot make a room right now, try again shortly"}`. Cloudflare's own rate limiting binding is not used: on the Workers Free plan it accepts the configuration but refuses nothing (tested in production, card 524).

`ALLOWED_ORIGINS` in `wrangler.jsonc` is the deployed setting and lists only the production frontend. Set local origins in the `dev` script in `package.json`, not in `wrangler.jsonc`; keep origins exact and avoid wildcard origins.
