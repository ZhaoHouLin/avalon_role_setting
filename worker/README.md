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
| `canAssassinate` | `true` only for the assassin while it is their turn |
| `ended` | `null`, or `{winner, reason, target}` |
| `roles` | role ids by seat once the game is over, otherwise `null` |

### Storage and limits

Role assignments, the game and session tokens are stored only in the room Durable Object. Public state and the `start` response never include role or game data. Which player played which quest card is not kept after the quest settles.

A room is deleted 6 hours after the last action (create, join, ready, start or a game action), and at the latest 24 hours after it was created. Reading does not count. The timer is only rewritten when it would move by 60 seconds or more.

Request bodies over 4096 bytes get `413` with `{"error":"Request body too large"}`. Preflight responses carry `Access-Control-Max-Age: 7200`.

Live WebSocket synchronization, offline or skipped players, moving to another phone, leaving or removing players, and frontend integration are not implemented yet.

Room codes in URLs are case-insensitive; responses always use uppercase.

Creating and joining rooms are rate limited per `CF-Connecting-IP` with Cloudflare Rate Limiting bindings: 10 creations and 60 joins per 60 seconds. Exceeding a limit returns `429` with `{"error":"Too many requests"}`. The counters are kept per Cloudflare location and are approximate, so treat them as abuse protection rather than an exact quota.

`ALLOWED_ORIGINS` in `wrangler.jsonc` is the deployed setting and lists only the production frontend. Set local origins in the `dev` script in `package.json`, not in `wrangler.jsonc`; keep origins exact and avoid wildcard origins.
