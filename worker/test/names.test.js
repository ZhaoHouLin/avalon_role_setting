import { describe, expect, it } from "vitest";
import { bearer, client, createRoom, join, send } from "./helpers.js";

const INVISIBLE = {
  "U+2066": "\u2066", "U+2069": "\u2069", "U+034F": "\u034f", "U+FE0F": "\ufe0f", "U+3164": "\u3164",
  "U+115F": "\u115f", "U+1160": "\u1160", "U+200B": "\u200b", "U+FEFF": "\ufeff", "U+00AD": "\u00ad",
};
const places = (c) => ({ front: `${c}小明`, middle: `小${c}明`, end: `小明${c}` });
const namesIn = async (response) => (await response.json()).players.map((player) => player.name);

async function expectError(response, status, message) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
}

describe("names: what cannot be seen does not count", () => {
  for (const [label, c] of Object.entries(INVISIBLE)) {
    it(`${label} in front of, inside or after a name makes the same name, and is not kept`, async () => {
      const { roomCode } = await createRoom(client(), "小明");
      for (const [where, name] of Object.entries(places(c))) {
        const response = await join(client(), roomCode, name);
        expect(response.status, `${label} ${where}`).toBe(409);
        expect(await response.json()).toEqual({ error: "Name already in use" });
      }
      // In a room with nobody called 小明, the name is kept without it.
      const other = await createRoom(client(), "Host");
      const joined = await join(client(), other.roomCode, places(c).middle);
      expect(joined.status).toBe(201);
      expect(await namesIn(joined)).toEqual(["Host", "小明"]);
    });
  }

  it("the braille blank (U+2800) counts as unseen too: same name, and no name on its own", async () => {
    const { roomCode } = await createRoom(client(), "小明");
    for (const name of ["小明\u2800", "\u2800小明", "小\u2800明"]) {
      await expectError(await join(client(), roomCode, name), 409, "Name already in use");
    }
    for (const name of ["\u2800", "\u2800 \u2800"]) {
      const room = await createRoom(client(), "Host");
      await expectError(await join(client(), room.roomCode, name), 400, "Name must be 1 to 24 characters");
      await expectError(await client()("/api/rooms", { method: "POST", body: JSON.stringify({ hostName: name }) }), 400, "Host name must be 1 to 24 characters");
    }
    const other = await createRoom(client(), "Host");
    const joined = await join(client(), other.roomCode, "小\u2800明");
    expect(joined.status).toBe(201);
    expect(await namesIn(joined)).toEqual(["Host", "小明"]);
  });

  it("a host name is kept without what cannot be seen", async () => {
    const call = client();
    const created = await createRoom(call, "\u2066小\u034f明\u2069");
    const room = await (await call(`/api/rooms/${created.roomCode}`)).json();
    expect(room.players.map((player) => player.name)).toEqual(["小明"]);
  });

  it("a name with nothing visible left is refused like an empty one", async () => {
    for (const name of ["\u3164", "\u115f\u1160", "\u200b\ufeff\u00ad", "\u2066\u2069", "\ufe0f", " \u3164 "]) {
      const { roomCode } = await createRoom(client(), "Host");
      await expectError(await join(client(), roomCode, name), 400, "Name must be 1 to 24 characters");
      await expectError(await client()("/api/rooms", { method: "POST", body: JSON.stringify({ hostName: name }) }), 400, "Host name must be 1 to 24 characters");
    }
  });

  it("the 24-character limit counts what is left", async () => {
    const { roomCode } = await createRoom(client(), "Host");
    const joined = await join(client(), roomCode, `小明${"\u200b".repeat(30)}`);
    expect(joined.status).toBe(201);
    expect(await namesIn(joined)).toEqual(["Host", "小明"]);
  });

  it("ordinary Chinese, English, Japanese and emoji names join and look exactly as typed", async () => {
    const names = ["小明", "Alice Lee", "さくら", "小明😀", "❤️阿華", "👨‍👩‍👧 一家", "🏳️‍🌈Lee", "🇹🇼台灣", "👍🏽好"];
    const { roomCode } = await createRoom(client(), "Host");
    for (const name of names) expect((await join(client(), roomCode, name)).status, name).toBe(201);
    const room = await (await client()(`/api/rooms/${roomCode}`)).json();
    expect(room.players.map((player) => player.name)).toEqual(["Host", ...names]);
  });

  it("an emoji written with or without its invisible style mark is the same name", async () => {
    const { roomCode } = await createRoom(client(), "小明😀");
    await expectError(await join(client(), roomCode, "小明😀\ufe0f"), 409, "Name already in use");
    await expectError(await join(client(), roomCode, "小明\u200b😀"), 409, "Name already in use");
    const other = await createRoom(client(), "Host");
    expect((await join(client(), other.roomCode, "❤️阿華")).status).toBe(201);
    await expectError(await join(client(), other.roomCode, "❤阿華"), 409, "Name already in use");
  });

  it("a player is not stopped by their own name when coming back or moving to a new phone", async () => {
    const call = client();
    const host = await createRoom(call, "Host");
    const code = host.roomCode;
    const response = await join(call, code, "\u2066小明😀\u2069");
    expect(response.status).toBe(201);
    const me = await response.json();
    // Coming back on the same phone: the seat answers to its token.
    const again = await call(`/api/rooms/${code}/me`, { headers: bearer(me) });
    expect(again.status).toBe(200);
    expect((await again.json()).players.find((player) => player.id === me.playerId).name).toBe("小明😀");
    // Moving to a new phone with a code.
    const transfer = await send(call, code, me, "transfer", {});
    expect(transfer.status).toBe(200);
    const moved = await client()(`/api/rooms/${code}/claim`, { method: "POST", body: JSON.stringify({ code: (await transfer.json()).code }) });
    expect(moved.status).toBe(200);
    const view = await moved.json();
    expect(view.playerId).toBe(me.playerId);
    expect(view.players.map((player) => player.name)).toEqual(["Host", "小明😀"]);
    // The new phone's token works; somebody else can still join under another name.
    const after = await client()(`/api/rooms/${code}/me`, { headers: bearer(view) });
    expect(after.status).toBe(200);
    expect((await join(client(), code, "阿華")).status).toBe(201);
  });

  // Names that are stored as typed, a few to a room (a room takes 10).
  async function keptAsTyped(names) {
    for (let i = 0; i < names.length; i += 8) {
      const batch = names.slice(i, i + 8);
      const { roomCode } = await createRoom(client(), "Host");
      for (const name of batch) expect((await join(client(), roomCode, name)).status, JSON.stringify(name)).toBe(201);
      const room = await (await client()(`/api/rooms/${roomCode}`)).json();
      expect(room.players.map((player) => player.name)).toEqual(["Host", ...batch]);
    }
  }

  it("keycaps 0️⃣–9️⃣, #️⃣ and *️⃣ are stored as typed, with their style mark and without it", async () => {
    const keys = [..."0123456789#*"];
    await keptAsTyped([
      ...keys.map((key) => `小明${key}\ufe0f\u20e3`),
      ...keys.map((key) => `阿華${key}\u20e3`),
    ]);
  });

  it("every kind of emoji sequence is stored as typed", async () => {
    await keptAsTyped([
      "小明1️⃣", // keycap
      "小明🇹🇼", // flag
      "小明🏴󠁧󠁢󠁥󠁮󠁧󠁿", // subdivision flag (England): tag characters
      "小明👍🏽", // skin tone
      "小明👨‍👩‍👧", // family, joined
      "小明👨‍💻", // job, joined
      "小明❤️", // text-style emoji with its style mark
      "小明☺️", // the same, another one
      "小明🏳️‍🌈", // style mark and joiner
      "小明👩🏽‍💻", // skin tone and joiner
      "小明©️", // a symbol with its style mark
      "小明🧑‍🤝‍🧑", // several joiners
    ]);
  });

  it("invisible characters slipped into or around a keycap cannot make a look-alike of it", async () => {
    const { roomCode } = await createRoom(client(), "小明1️⃣");
    for (const name of ["小明1\u200b\ufe0f\u20e3", "小明\u20601️⃣", "小明1️⃣\u200b", "小明1\ufe0f\u200b\u20e3", "\ufeff小明1️⃣", "小明1⃣", "小明1\ufe0f\ufe0f\u20e3"]) {
      await expectError(await join(client(), roomCode, name), 409, "Name already in use");
    }
    // Kept, with nothing invisible left outside a whole emoji.
    const other = await createRoom(client(), "Host");
    const joined = await join(client(), other.roomCode, "小明1\u200b\ufe0f\u20e3");
    expect(joined.status).toBe(201);
    expect(await namesIn(joined)).toEqual(["Host", "小明1\u20e3"]);
    const again = await join(client(), other.roomCode, "阿華\u20601\ufe0f\u20e3\u200b");
    expect(again.status).toBe(201);
    expect((await namesIn(again)).at(-1)).toBe("阿華1\ufe0f\u20e3");
  });
});
