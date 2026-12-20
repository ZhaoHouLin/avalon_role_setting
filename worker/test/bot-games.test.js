import { describe, expect, it } from "vitest";
import { botMove } from "../../app/test-table/bot.js";
import { readMe, send, startedRoom } from "./helpers.js";

// The same bots as on the test table, each reading only its own seat's view, play whole games.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

async function botGame(count, rules, seed) {
  const room = await startedRoom(count, rules);
  const random = seeded(seed);
  for (let round = 0; round < 300; round += 1) {
    // Reading is the same at any moment, so the phones read at once; their moves go one by one.
    const views = await Promise.all(room.sessions.map((session) => readMe(room, session)));
    if (views[0].game.stage === "over") return { room, views, game: views[0].game };
    // Everybody whose turn it is acts on what they were last sent; one stage at a time.
    let moved = 0;
    for (const [index, view] of views.entries()) {
      const move = botMove(view, null, random);
      if (!move) continue;
      const response = await send(room.call, room.code, room.sessions[index], move.type, move.body);
      expect(response.status, `${move.type} ${JSON.stringify(move.body)}`).toBe(200);
      moved += 1;
    }
    expect(moved).toBeGreaterThan(0);
  }
  throw new Error("The game never ended");
}

// Quests begun: those with a result, and one more when five rejected teams ended the game.
const begun = (game) => game.results.length + (game.ended.reason === "rejects" ? 1 : 0);
// The Lady is used after quests 2, 3 and 4, if the game went on after them.
const ladyUses = (game) => [2, 3, 4].filter((quest) => quest < begun(game)).length;

function expectLady(views, game) {
  expect(game.lady.checks.filter((check) => check.target)).toHaveLength(ladyUses(game));
  for (const [index, view] of views.entries()) {
    for (const check of view.game.lady.checks) {
      if (check.holder === index + 1) expect(check.side).toMatch(/^(good|evil)$/);
      else expect(check).not.toHaveProperty("side");
    }
  }
}

const LANCELOT = ["percival", "morgana", "lancelot"];

// A whole game is some 60 to 150 rounds of every phone reading its view. Read one by one, a 10
// player game took about 3 s alone on Windows, and the full suite on two workers sometimes pushed
// it past vitest's 5 s. Reading at once brings it to under 2 s; the limit leaves room for a busy machine.
const WHOLE_GAME = 20000;

describe("bots play whole games", { timeout: WHOLE_GAME }, () => {
  it.each([
    ["the Lady of the Lake only", 7, { roles: null, lady: true, lancelot: 1 }],
    ["Lancelot game 1", 7, { roles: LANCELOT, lady: false, lancelot: 1 }],
    ["Lancelot game 2", 7, { roles: LANCELOT, lady: false, lancelot: 2 }],
    ["Lancelot game 3", 7, { roles: LANCELOT, lady: false, lancelot: 3 }],
    ["the Lady and Lancelot game 1", 8, { roles: LANCELOT, lady: true, lancelot: 1 }],
    ["the Lady and Lancelot game 2", 9, { roles: LANCELOT, lady: true, lancelot: 2 }],
    ["the Lady and Lancelot game 3", 6, { roles: ["percival", "lancelot"], lady: true, lancelot: 3 }],
    ["10 players with Percival, Morgana, Mordred, Oberon and the Lady", 10, { roles: ["percival", "morgana", "mordred", "oberon"], lady: true, lancelot: 1 }],
    ["10 players with Percival, Morgana, Mordred, Lancelot and the Lady", 10, { roles: ["percival", "morgana", "mordred", "lancelot"], lady: true, lancelot: 1 }],
  ])("with %s", async (_, count, rules, seed = count * 31 + rules.lancelot) => {
    const { views, game } = await botGame(count, rules, seed);
    expect(game.ended.winner).toMatch(/^(good|evil)$/);
    expect(game.roles).toHaveLength(count);
    if (rules.lady) expectLady(views, game);
    else expect(game.lady).toBeNull();
    if (rules.roles?.includes("lancelot")) {
      const flips = rules.lancelot === 3 ? 0 : Math.max(0, begun(game) - 2);
      expect(game.lancelot.flips).toHaveLength(flips);
      expect(game.roles.filter((id) => id.startsWith("lancelot-")).sort()).toEqual(["lancelot-evil", "lancelot-good"]);
    } else {
      expect(game.lancelot).toBeNull();
    }
  });

  it("play several seeds of the Lady with Lancelot game 1 to the end", async () => {
    for (const seed of [1, 2, 3]) {
      const { views, game } = await botGame(7, { roles: LANCELOT, lady: true, lancelot: 1 }, seed);
      expect(game.stage).toBe("over");
      expectLady(views, game);
    }
  }, 3 * WHOLE_GAME);
});
