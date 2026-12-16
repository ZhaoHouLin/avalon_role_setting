# Avalon multiplayer Worker

Initial backend vertical slice for private rooms. The frontend remains on GitHub Pages; the Worker uses one SQLite-backed Durable Object per room.

## Local development

```sh
cd worker
npm ci
npm test
npm run dev
```

No Cloudflare account binding or remote resource is needed for the tests. `wrangler deploy --dry-run` validates the bundle without publishing. Deploying for real is a separate, explicitly approved operation.

## Current API

All API responses are `Cache-Control: no-store`. Requests must include the configured exact `Origin`.

- `POST /api/rooms` with `{"hostName":"..."}` creates an eight-character room and makes the creator its first player. Response includes a bearer session token; keep it client-side only.
- `POST /api/rooms/:code/join` with `{"name":"..."}` joins during lobby and returns that player's session token.
- `GET /api/rooms/:code` returns public lobby/game state only.
- `POST /api/rooms/:code/ready` with `Authorization: Bearer <token>` and `{"ready":true|false}` updates the caller's lobby readiness.
- `POST /api/rooms/:code/start` with `Authorization: Bearer <token>` starts a 5–10 player game only when every player is ready; only the host can start.
- `GET /api/rooms/:code/me` with the session token returns only that player's assigned role and knowledge hint.

Role assignments and session tokens are stored only in the room Durable Object. Public state never includes role data. Room state expires after six hours. Live WebSocket synchronization, ready-state UX, reconnect support, per-IP rate limiting, and frontend integration are not implemented in this first slice yet.

Configure `ALLOWED_ORIGINS` in `wrangler.jsonc` for local development; keep production origins exact and avoid wildcard origins.
