import { describe, expect, it } from "vitest";
import { bearer, client, createRoom, join } from "./helpers.js";

const bytes = (text) => new TextEncoder().encode(text).length;

// A valid JSON object padded with trailing spaces to an exact number of bytes.
const padded = (object, size) => {
  const text = JSON.stringify(object);
  return text + " ".repeat(size - bytes(text));
};

// Sent without a Content-Length header.
function streamed(text, chunkSize = 512) {
  const data = new TextEncoder().encode(text);
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= data.length) return controller.close();
      controller.enqueue(data.slice(offset, offset + chunkSize));
      offset += chunkSize;
    },
  });
}

const post = (call, path, body, headers = {}) => call(path, { method: "POST", headers, body, duplex: "half" });

async function expectTooLarge(response) {
  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({ error: "Request body too large" });
}

describe("request body limit", () => {
  it("accepts exactly 4096 bytes and refuses 4097", async () => {
    const call = client();
    expect((await post(call, "/api/rooms", padded({ hostName: "Host" }, 4096))).status).toBe(201);
    await expectTooLarge(await post(call, "/api/rooms", padded({ hostName: "Host" }, 4097)));
  });

  it("counts bytes rather than characters", async () => {
    const call = client();
    // Each of these characters is 3 bytes: 1400 of them are under 4096 characters.
    const body = JSON.stringify({ hostName: "Host", note: "梅".repeat(1400) });
    expect(body.length).toBeLessThan(4096);
    expect(bytes(body)).toBeGreaterThan(4096);
    await expectTooLarge(await post(call, "/api/rooms", body));
    const fits = padded({ hostName: "梅林" }, 4096);
    expect(fits.length).toBe(4092);
    expect((await post(call, "/api/rooms", fits)).status).toBe(201);
  });

  it("counts a stream that has no Content-Length", async () => {
    const call = client();
    expect((await post(call, "/api/rooms", streamed(padded({ hostName: "Host" }, 4096)))).status).toBe(201);
    await expectTooLarge(await post(call, "/api/rooms", streamed(padded({ hostName: "Host" }, 4097))));
  });

  it("limits joining and readying too", async () => {
    const call = client();
    const host = await createRoom(call);
    const code = host.roomCode;
    await expectTooLarge(await post(call, `/api/rooms/${code}/join`, padded({ name: "Big" }, 4097)));
    await expectTooLarge(await post(call, `/api/rooms/${code}/ready`, padded({ ready: true }, 4097), bearer(host)));
    const state = await (await call(`/api/rooms/${code}`)).json();
    expect(state.players.map(({ name, ready }) => [name, ready])).toEqual([["Host", false]]);
    expect((await join(call, code, "Small")).status).toBe(201);
    expect((await post(call, `/api/rooms/${code}/ready`, padded({ ready: true }, 4096), bearer(host))).status).toBe(200);
  });

  it("keeps the existing answer to malformed JSON", async () => {
    const response = await post(client(), "/api/rooms", "{");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid JSON" });
  });
});

describe("preflight", () => {
  it("may be cached for two hours", async () => {
    const response = await client()("/api/rooms", { method: "OPTIONS" });
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Max-Age")).toBe("7200");
  });
});
