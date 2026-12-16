import { exports } from "cloudflare:workers";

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
