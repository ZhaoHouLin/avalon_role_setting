import { expect } from "vitest";
import { current, play, readMe, send, startedRoom } from "./helpers.js";
import { backdate, edit, enterAll, MINUTE, ring, SECOND, stored } from "./socket.js";

// The deals the tests play with, by seat.
export const FIVE = ["merlin", "percival", "loyal", "morgana", "assassin"];
export const TEN = [
  "merlin", "percival", "loyal", "loyal", "loyal", "loyal", "mordred", "morgana", "assassin", "oberon",
];

// Overwrites the random deal.
export const rig = (room, roles, leader = 1) => edit(room, (value) => {
  value.players.forEach((player, index) => { player.role = { id: roles[index], seat: index + 1 }; });
  value.game.roles = roles;
  value.game.leader = leader;
});

// A started game with a known deal and every seat connected.
export async function table(roles = FIVE, leader = 1) {
  const room = await startedRoom(roles.length);
  await rig(room, roles, leader);
  const connections = await enterAll(room);
  return { ...room, connections };
}

// Waits for the room to have stored something that a socket event leads to.
export async function eventually(room, accepts) {
  const deadline = Date.now() + 2 * SECOND;
  for (;;) {
    const value = await stored(room);
    if (accepts(value)) return value;
    if (Date.now() >= deadline) throw new Error("The room never got there");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export async function close(room, ...seats) {
  for (const seat of seats) room.connections[seat - 1].ws.close(1000);
  await eventually(room, ({ live }) => seats.every((seat) => live.away[room.sessions[seat - 1].playerId]));
}

// Closes the seats' connections and lets the 2 minutes pass for all of them at once.
export async function vanish(room, ...seats) {
  await close(room, ...seats);
  for (const seat of seats) await backdate(room, room.sessions[seat - 1], 2 * MINUTE);
  await ring(room);
}

export const gameOf = async (room) => (await stored(room)).game;

export const vote = async (room, seat, approve) => play(room, seat, "vote", { step: (await current(room)).step, approve });

export const attempt = async (room, seat, action, fields = {}) => send(
  room.call, room.code, room.sessions[seat - 1], action, { step: (await gameOf(room)).step, ...fields },
);

export const canAssassinate = async (room) => {
  const seats = [];
  for (const [index, session] of room.sessions.entries()) {
    if ((await readMe(room, session)).game.canAssassinate) seats.push(index + 1);
  }
  return seats;
};

// Puts the game at the point where Merlin is to be named.
export async function toAssassination(room) {
  await edit(room, (value) => {
    const results = [1, 2, 3].map((quest) => ({ quest, team: [1, 2], successes: 2, fails: 0, success: true }));
    Object.assign(value.game, {
      stage: "assassin", step: value.game.step + 1, results, assassin: value.game.roles.indexOf("assassin") + 1,
    });
    value.stepAt = Date.now();
  });
  await ring(room);
  expect((await gameOf(room)).stage).toBe("assassin");
}
