import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("deployed origin configuration", () => {
  it.each(["POST", "OPTIONS"])("rejects %s from http://localhost:3000", async (method) => {
    const response = await exports.default.fetch("https://avalon.test/api/rooms", {
      method,
      headers: { Origin: "http://localhost:3000" },
      body: method === "POST" ? JSON.stringify({ hostName: "ZZ" }) : undefined,
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
