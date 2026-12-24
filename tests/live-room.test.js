import test from 'node:test'
import assert from 'node:assert/strict'
import { connectRoom } from '../app/utils/live-room.js'

class FakeSocket {
  static instances = []
  constructor(url) {
    this.url = url
    this.sent = []
    this.closedWith = undefined
    FakeSocket.instances.push(this)
  }
  send(text) { this.sent.push(text) }
  close(code) { this.closedWith = code }
  open() { this.onopen?.({}) }
  receive(data) { this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) }) }
  drop(code = 1006) { this.onclose?.({ code }) }
}

function clock() {
  const timers = new Map()
  let nextId = 1
  return {
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id },
    clearTimeout: (id) => { timers.delete(id) },
    pending: () => [...timers.values()].map((timer) => timer.ms),
    // Runs the earliest-registered timer, as if its time had come.
    fire() {
      const [id, timer] = [...timers.entries()][0]
      timers.delete(id)
      timer.fn()
      return timer.ms
    },
    fireWhere(ms) {
      const entry = [...timers.entries()].find(([, timer]) => timer.ms === ms)
      timers.delete(entry[0])
      entry[1].fn()
    },
    count: () => timers.size
  }
}

function setup(overrides = {}) {
  FakeSocket.instances = []
  const time = clock()
  const events = { states: [], statuses: [], ends: [] }
  const room = connectRoom({
    baseUrl: 'https://rooms.example', code: 'ABCD2345', token: 'tok-1', playerId: 'p1',
    onState: (message) => events.states.push(message),
    onStatus: (status) => events.statuses.push(status),
    onEnd: (reason) => events.ends.push(reason),
    ...overrides
  }, { WebSocketImpl: FakeSocket, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout })
  return { room, time, events, sockets: FakeSocket.instances }
}

const state = (playerId = 'p1', extra = {}) => ({ type: 'state', now: 1000, state: { playerId }, live: { presence: ['online'] }, ...extra })

test('connects to the ws address, sends hello first and is live after the first state', () => {
  const { sockets, events } = setup()
  assert.equal(sockets[0].url, 'wss://rooms.example/api/rooms/ABCD2345/ws')
  assert.deepEqual(events.statuses, ['connecting'])
  sockets[0].open()
  assert.deepEqual(sockets[0].sent, ['{"type":"hello","token":"tok-1"}'])
  assert.deepEqual(events.statuses, ['connecting'])
  sockets[0].receive(state())
  assert.deepEqual(events.statuses, ['connecting', 'live'])
  sockets[0].receive(state())
  assert.deepEqual(events.statuses, ['connecting', 'live'])
})

test('a plain http base address becomes ws', () => {
  const { sockets } = setup({ baseUrl: 'http://localhost:8787' })
  assert.equal(sockets[0].url, 'ws://localhost:8787/api/rooms/ABCD2345/ws')
})

test('sends ping every 25 seconds and ignores pong', () => {
  const { sockets, time, events } = setup()
  sockets[0].open()
  assert.deepEqual(time.pending(), [25_000])
  assert.equal(time.fire(), 25_000)
  assert.deepEqual(sockets[0].sent.slice(1), ['ping'])
  assert.deepEqual(time.pending(), [25_000])
  time.fire()
  assert.deepEqual(sockets[0].sent.slice(1), ['ping', 'ping'])
  sockets[0].receive('pong')
  assert.deepEqual(events.states, [])
  assert.deepEqual(events.ends, [])
})

test('passes the whole state message on when it is for this seat', () => {
  const { sockets, events } = setup()
  sockets[0].open()
  const message = state('p1', { now: 5555 })
  sockets[0].receive(message)
  assert.deepEqual(events.states, [message])
})

test('a state for another seat closes the connection, ends with mismatch and does not reconnect', () => {
  const { sockets, time, events } = setup()
  sockets[0].open()
  sockets[0].receive(state('someone-else'))
  assert.equal(sockets[0].closedWith !== undefined, true)
  assert.deepEqual(events.states, [])
  assert.deepEqual(events.ends, ['mismatch'])
  sockets[0].drop(1000)
  assert.equal(time.pending().includes(1000), false)
  assert.equal(sockets.length, 1)
  assert.deepEqual(events.ends, ['mismatch'])
})

for (const code of [4000, 4001, 4401, 4404]) {
  test(`close code ${code} ends the connection without reconnecting`, () => {
    const { sockets, time, events } = setup()
    sockets[0].open()
    sockets[0].receive(state())
    sockets[0].drop(code)
    assert.deepEqual(events.ends, [code])
    assert.equal(time.count(), 0)
    assert.equal(sockets.length, 1)
    assert.equal(events.statuses.includes('retrying'), false)
  })
}

test('any other close retries after 1, 2, 4, 8, 15 and then 15 seconds', () => {
  const { sockets, time, events } = setup()
  const waits = []
  for (let i = 0; i < 7; i += 1) {
    sockets.at(-1).drop(1006)
    waits.push(time.pending().at(-1))
    time.fireWhere(time.pending().at(-1))
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 15000, 15000, 15000])
  assert.equal(sockets.length, 8)
  assert.equal(events.statuses.filter((status) => status === 'retrying').length, 7)
  assert.deepEqual(events.ends, [])
})

test('a received state starts the waiting over from 1 second', () => {
  const { sockets, time } = setup()
  sockets[0].drop(1006)
  time.fireWhere(1000)
  sockets[1].drop(1006)
  time.fireWhere(2000)
  sockets[2].drop(1006)
  time.fireWhere(4000)
  sockets[3].open()
  sockets[3].receive(state())
  sockets[3].drop(1006)
  assert.equal(time.pending().includes(1000), true)
})

test('only connecting, live and retrying are ever reported as status', () => {
  const { sockets, time, events } = setup()
  sockets[0].open()
  sockets[0].receive(state())
  sockets[0].drop(1006)
  time.fireWhere(1000)
  sockets[1].open()
  sockets[1].receive(state())
  sockets[1].drop(4001)
  assert.deepEqual(events.statuses, ['connecting', 'live', 'retrying', 'connecting', 'live'])
})

test('a socket that cannot even be created is retried like a closed one', () => {
  FakeSocket.instances = []
  const time = clock()
  const statuses = []
  let attempts = 0
  class Broken { constructor() { attempts += 1; throw new Error('blocked') } }
  connectRoom({ baseUrl: 'https://rooms.example', code: 'ABCD2345', token: 't', playerId: 'p1', onState() {}, onStatus: (s) => statuses.push(s), onEnd() {} },
    { WebSocketImpl: Broken, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout })
  assert.deepEqual(time.pending(), [1000])
  time.fire()
  assert.equal(attempts, 2)
  assert.deepEqual(statuses, ['connecting', 'retrying', 'connecting', 'retrying'])
})

test('retry reconnects at once, replaces the old socket and cancels the waiting timer', () => {
  const { room, sockets, time } = setup()
  sockets[0].open()
  sockets[0].receive(state())
  sockets[0].drop(1006)
  assert.deepEqual(time.pending(), [1000])
  room.retry()
  assert.equal(sockets.length, 2)
  assert.equal(time.pending().includes(1000), false)
  // the old one must not start another connection when it finally reports closing
  sockets[0].drop(1006)
  assert.equal(sockets.length, 2)
})

test('retry on a live connection closes it and opens a fresh one', () => {
  const { room, sockets } = setup()
  sockets[0].open()
  sockets[0].receive(state())
  room.retry()
  assert.equal(sockets[0].closedWith !== undefined, true)
  assert.equal(sockets.length, 2)
  sockets[0].drop(1000)
  assert.equal(sockets.length, 2)
})

test('retry works again after the seat was opened elsewhere (4000)', () => {
  const { room, sockets, events } = setup()
  sockets[0].open()
  sockets[0].receive(state())
  sockets[0].drop(4000)
  assert.deepEqual(events.ends, [4000])
  room.retry()
  assert.equal(sockets.length, 2)
  sockets[1].open()
  assert.deepEqual(sockets[1].sent, ['{"type":"hello","token":"tok-1"}'])
})

test('after close nothing happens any more, not even retry or late events', () => {
  const { room, sockets, time, events } = setup()
  sockets[0].open()
  sockets[0].receive(state())
  room.close()
  assert.equal(sockets[0].closedWith !== undefined, true)
  assert.equal(time.count(), 0)
  const seen = { states: events.states.length, statuses: events.statuses.length }
  sockets[0].receive(state())
  sockets[0].drop(1006)
  room.retry()
  assert.equal(sockets.length, 1)
  assert.equal(time.count(), 0)
  assert.deepEqual({ states: events.states.length, statuses: events.statuses.length }, seen)
  assert.deepEqual(events.ends, [])
})

test('the token is only ever sent in the hello message', () => {
  const { sockets, time } = setup()
  sockets[0].open()
  time.fire()
  assert.equal(sockets[0].url.includes('tok-1'), false)
  assert.deepEqual(sockets[0].sent.filter((text) => text.includes('tok-1')), ['{"type":"hello","token":"tok-1"}'])
})

// --- A handshake the server refuses shows up as a plain 1006 -------------------------------

const settle = () => new Promise((resolve) => setImmediate(resolve))

test('a handshake that fails because the room is gone ends with 4404 and does not reconnect', async () => {
  let asked = 0
  const { sockets, time, events } = setup({ checkRoom: async () => { asked += 1; return false } })
  sockets[0].drop(1006)
  await settle()
  assert.equal(asked, 1)
  assert.deepEqual(events.ends, [4404])
  assert.equal(time.count(), 0)
  assert.equal(sockets.length, 1)
})

test('a handshake that fails while the room is still there is retried as before', async () => {
  const { sockets, time, events } = setup({ checkRoom: async () => true })
  sockets[0].drop(1006)
  await settle()
  assert.deepEqual(events.ends, [])
  assert.deepEqual(time.pending(), [1000])
  time.fire()
  assert.equal(sockets.length, 2)
})

test('a handshake that fails while the server cannot be asked either is retried as before', async () => {
  const { sockets, time, events } = setup({ checkRoom: async () => null })
  sockets[0].drop(1006)
  await settle()
  assert.deepEqual(events.ends, [])
  assert.deepEqual(time.pending(), [1000])
})

test('a connection that had opened and then dropped is retried without asking', async () => {
  let asked = 0
  const { sockets, time } = setup({ checkRoom: async () => { asked += 1; return false } })
  sockets[0].open()
  sockets[0].receive(state())
  sockets[0].drop(1006)
  await settle()
  assert.equal(asked, 0)
  assert.deepEqual(time.pending(), [1000])
})

test('an answer that comes back after close or retry changes nothing', async () => {
  let answer
  const { room, sockets, time, events } = setup({ checkRoom: () => new Promise((resolve) => { answer = resolve }) })
  sockets[0].drop(1006)
  await settle()
  room.retry()
  assert.equal(sockets.length, 2)
  answer(false)
  await settle()
  assert.deepEqual(events.ends, [])
  sockets[1].drop(1006)
  await settle()
  room.close()
  answer(false)
  await settle()
  assert.deepEqual(events.ends, [])
  assert.equal(time.count(), 0)
})

test('a seat turned away for coming and going too often (4429) tries again by itself, without ending', () => {
  const { sockets, events, time } = setup()
  sockets[0].open()
  sockets[0].drop(4429)
  assert.deepEqual(events.ends, [])
  assert.equal(events.statuses.at(-1), 'retrying')
  time.fire()
  assert.equal(sockets.length, 2)
})
