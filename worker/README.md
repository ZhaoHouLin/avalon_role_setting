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

### Live updates

`GET /api/rooms/:code/ws` with a WebSocket upgrade and an allowed `Origin`. Failures: `403` origin, `426` no upgrade, `404` no such room, `503` when the room already has 50 connections.

The first message must be `{"type":"hello","token":"..."}` (at most 4096 bytes), within 10 seconds. Later messages are ignored. The client should send the text `ping` at least every 30 seconds and gets `pong`; a connection silent for 60 seconds counts as gone. A seat may hold 3 connections; a fourth closes the oldest.

| Close code | Meaning |
| --- | --- |
| `4000` | replaced by a newer connection, or the player left or was removed |
| `4401` | bad `hello` or session |
| `4404` | the room is gone |
| `4408` | no `hello` in time |

After `hello`, and on every change, each connection receives:

```json
{"type":"state","now":0,"state":{},"live":{"presence":["online"],"skip":null,"notices":[]}}
```

| Field | Content |
| --- | --- |
| `now` | server time in milliseconds |
| `state` | the same body as this player's `/me` |
| `live.presence` | by seat: `online`, `away` (no connection for under 2 minutes) or `offline` (2 minutes or more, or pressed leave) |
| `live.skip` | `null` without a running game, otherwise `{host, anyone}`: when `skip` opens to each |
| `live.notices` | the last 20, oldest first: `{at, type, name}`. Types are `host-changed`, `leader-skipped`, `left`, `kicked`, `aborted` and `skipped`; the last also has the `stage` |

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

A room is deleted 6 hours after the last action (create, join, ready, start, leave, kick or a game action, including skip), and at the latest 24 hours after it was created. Reading, connecting, disconnecting and pings do not count. The timer is only rewritten when it would move by 60 seconds or more. While somebody is online the room's single alarm is also used to notice absences.

Presence and notices are stored only once somebody has connected.

Request bodies over 4096 bytes get `413` with `{"error":"Request body too large"}`. Preflight responses carry `Access-Control-Max-Age: 7200`.

Moving to another phone and frontend integration are not implemented yet.

Room codes in URLs are case-insensitive; responses always use uppercase.

Creating and joining rooms are rate limited per `CF-Connecting-IP` with Cloudflare Rate Limiting bindings: 10 creations and 60 joins per 60 seconds. Exceeding a limit returns `429` with `{"error":"Too many requests"}`. The counters are kept per Cloudflare location and are approximate, so treat them as abuse protection rather than an exact quota.

`ALLOWED_ORIGINS` in `wrangler.jsonc` is the deployed setting and lists only the production frontend. Set local origins in the `dev` script in `package.json`, not in `wrangler.jsonc`; keep origins exact and avoid wildcard origins.
