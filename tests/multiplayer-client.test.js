import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createMultiplayerApi, normalizeRoomCode, joinUrl, moveUrl, serverClock, secondsLeft, roomExists, claimClock
} from '../app/utils/multiplayer.js'

const BASE = 'https://rooms.example'

function recorder(respond) {
  const calls = []
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method, auth: options.headers?.Authorization, body: options.body ? JSON.parse(options.body) : undefined })
    return respond(url, options)
  }
  return { calls, api: createMultiplayerApi(BASE, fetchImpl) }
}

test('every remaining method uses the documented path, verb, body and credentials', async () => {
  const { calls, api } = recorder(() => Response.json({}))
  await api.leaveRoom('ABCD2345', 'tok')
  await api.kickPlayer('ABCD2345', 'tok', 'p-2')
  await api.moveSeats('ABCD2345', 'tok', ['p-2', 'p-1'])
  await api.transferSeat('ABCD2345', 'tok')
  await api.approveClaim('ABCD2345', 'tok', 'claim-1')
  assert.deepEqual(calls, [
    { url: 'https://rooms.example/api/rooms/ABCD2345/leave', method: 'POST', auth: 'Bearer tok', body: {} },
    { url: 'https://rooms.example/api/rooms/ABCD2345/kick', method: 'POST', auth: 'Bearer tok', body: { playerId: 'p-2' } },
    { url: 'https://rooms.example/api/rooms/ABCD2345/seats', method: 'POST', auth: 'Bearer tok', body: { order: ['p-2', 'p-1'] } },
    { url: 'https://rooms.example/api/rooms/ABCD2345/transfer', method: 'POST', auth: 'Bearer tok', body: {} },
    { url: 'https://rooms.example/api/rooms/ABCD2345/claim/approve', method: 'POST', auth: 'Bearer tok', body: { claim: 'claim-1' } }
  ])
})

test('getMyRole is a GET of /me and getRoom is a GET without credentials', async () => {
  const { calls, api } = recorder(() => Response.json({}))
  await api.getMyRole('ABCD2345', 'tok')
  await api.getRoom('ABCD2345')
  assert.deepEqual(calls.map(({ url, method, auth }) => ({ url, method, auth })), [
    { url: 'https://rooms.example/api/rooms/ABCD2345/me', method: 'GET', auth: 'Bearer tok' },
    { url: 'https://rooms.example/api/rooms/ABCD2345', method: 'GET', auth: undefined }
  ])
})

test('claimWithCode sends no credentials and returns the new token and the state without it', async () => {
  const { calls, api } = recorder(() => Response.json({ roomCode: 'ABCD2345', playerId: 'p1', role: null, token: 'new-token' }))
  const result = await api.claimWithCode('ABCD2345', 'move-code')
  assert.deepEqual(calls[0], { url: 'https://rooms.example/api/rooms/ABCD2345/claim', method: 'POST', auth: undefined, body: { code: 'move-code' } })
  assert.deepEqual(result, { token: 'new-token', state: { roomCode: 'ABCD2345', playerId: 'p1', role: null } })
})

test('requestSeat sends the token only when the phone has one and keeps 202 as success', async () => {
  const body = { claim: 'c1', key: 'k1', check: '0042', approvals: 0, needed: 2, expiresAt: 5 }
  const { calls, api } = recorder(() => Response.json(body, { status: 202 }))
  assert.deepEqual(await api.requestSeat('ABCD2345', 'p-3', ''), body)
  await api.requestSeat('ABCD2345', 'p-3', 'have-seat')
  assert.equal(calls[0].auth, undefined)
  assert.deepEqual(calls[0].body, { playerId: 'p-3' })
  assert.equal(calls[1].auth, 'Bearer have-seat')
})

test('pollSeat answers not done on 202 and done with token and state on 200', async () => {
  let reply = Response.json({ approvals: 1, needed: 2, expiresAt: 99 }, { status: 202 })
  const { calls, api } = recorder(() => reply)
  assert.deepEqual(await api.pollSeat('ABCD2345', 'c1', 'k1'), { done: false, approvals: 1, needed: 2, expiresAt: 99 })
  assert.deepEqual(calls[0].body, { claim: 'c1', key: 'k1' })
  assert.equal(calls[0].auth, undefined)
  reply = Response.json({ phase: 'playing', playerId: 'p1', token: 'fresh' })
  assert.deepEqual(await api.pollSeat('ABCD2345', 'c1', 'k1'), { done: true, token: 'fresh', state: { phase: 'playing', playerId: 'p1' } })
})

test('errors carry the HTTP status and the backend message, and never a credential', async () => {
  const { api } = recorder(() => Response.json({ error: 'Invalid session' }, { status: 401 }))
  await assert.rejects(() => api.getMyRole('ABCD2345', 'very-secret-token'), (error) => {
    assert.equal(error.status, 401)
    assert.equal(error.message, 'Invalid session')
    assert.equal(JSON.stringify({ ...error, message: error.message, stack: '' }).includes('very-secret-token'), false)
    return true
  })
})

test('a request that cannot reach the server fails with status 0 and Network error', async () => {
  const api = createMultiplayerApi(BASE, async () => { throw new TypeError('fetch failed: very-secret-token') })
  await assert.rejects(() => api.setReady('ABCD2345', 'very-secret-token', true), (error) => {
    assert.equal(error.status, 0)
    assert.equal(error.message, 'Network error')
    return true
  })
})

test('an unconfigured API rejects every method without sending anything', async () => {
  let sent = 0
  const api = createMultiplayerApi('', async () => { sent += 1; return Response.json({}) })
  const calls = [
    () => api.createRoom('a'), () => api.joinRoom('ABCD2345', 'a'), () => api.getRoom('ABCD2345'),
    () => api.setReady('ABCD2345', 't', true), () => api.startGame('ABCD2345', 't'), () => api.getMyRole('ABCD2345', 't'),
    () => api.leaveRoom('ABCD2345', 't'), () => api.kickPlayer('ABCD2345', 't', 'p'), () => api.moveSeats('ABCD2345', 't', []), () => api.transferSeat('ABCD2345', 't'),
    () => api.claimWithCode('ABCD2345', 'c'), () => api.requestSeat('ABCD2345', 'p', ''), () => api.pollSeat('ABCD2345', 'c', 'k'),
    () => api.approveClaim('ABCD2345', 't', 'c')
  ]
  for (const call of calls) await assert.rejects(call, /not configured/)
  assert.equal(sent, 0)
})

test('normalizeRoomCode cleans spaces, hyphens and case, and refuses anything else', () => {
  assert.equal(normalizeRoomCode(' abcd-2345 '), 'ABCD2345')
  assert.equal(normalizeRoomCode('ab cd 23 45'), 'ABCD2345')
  assert.equal(normalizeRoomCode('ABCD234'), null)
  assert.equal(normalizeRoomCode('ABCD23456'), null)
  assert.equal(normalizeRoomCode('ABCD234I'), null)
  assert.equal(normalizeRoomCode('ABCD234O'), null)
  assert.equal(normalizeRoomCode('ABCD2341'), null)
  assert.equal(normalizeRoomCode('ABCD2340'), null)
  assert.equal(normalizeRoomCode(''), null)
  assert.equal(normalizeRoomCode(undefined), null)
})

test('joinUrl and moveUrl build the page address, with the move code only after the hash', () => {
  assert.equal(joinUrl('https://a.example', '/avalon/', 'ABCD2345'), 'https://a.example/avalon/play/?room=ABCD2345')
  assert.equal(joinUrl('http://localhost:3000', '/', 'ABCD2345'), 'http://localhost:3000/play/?room=ABCD2345')
  assert.equal(moveUrl('https://a.example', '/avalon/', 'ABCD2345', 'abc123'), 'https://a.example/avalon/play/?room=ABCD2345#move=abc123')
})

test('serverClock gives the offset to the server and secondsLeft counts down on server time', () => {
  assert.equal(serverClock(10_000, 4_000), 6_000)
  assert.equal(serverClock(1_000, 4_000), -3_000)
  // the server is 6 s ahead; the claim lapses at server time 130 000 and the phone clock says 100 000
  assert.equal(secondsLeft(130_000, 6_000, 100_000), 24)
  assert.equal(secondsLeft(130_000, 6_000, 100_001), 24)
  assert.equal(secondsLeft(130_000, 6_000, 124_000), 0)
  assert.equal(secondsLeft(130_000, 6_000, 200_000), 0)
})

test('roomExists is true for a room, false only for 404 and unknown otherwise', async () => {
  const answers = { ROOMHERE: () => Response.json({ roomCode: 'ROOMHERE', players: [] }),
    ROOMGONE: () => Response.json({ error: 'Room not found' }, { status: 404 }),
    BUSYBUSY: () => Response.json({ error: 'Internal error' }, { status: 500 }) }
  const { api } = recorder((url) => answers[url.split('/').pop()]())
  assert.equal(await roomExists(api, 'ROOMHERE'), true)
  assert.equal(await roomExists(api, 'ROOMGONE'), false)
  assert.equal(await roomExists(api, 'BUSYBUSY'), null)
  const offline = createMultiplayerApi(BASE, async () => { throw new TypeError('Failed to fetch') })
  assert.equal(await roomExists(offline, 'ROOMHERE'), null)
})

test('claimClock reads the server time off a fresh 2 minute claim, so a fast phone still counts 2 minutes', () => {
  const serverNow = 1_000_000
  const phoneNow = serverNow + 90_000 // the phone is 90 seconds ahead
  const offset = claimClock(serverNow + 120_000, phoneNow)
  assert.equal(offset, -90_000)
  assert.equal(secondsLeft(serverNow + 120_000, offset, phoneNow), 120)
})

test('game actions post the step and their field to the documented paths with the seat token', async () => {
  const { calls, api } = recorder(() => Response.json({ ok: true }))
  await api.act('ABCD2345', 'tok', 'team', { step: 3, seats: [1, 2] })
  await api.act('ABCD2345', 'tok', 'vote', { step: 4, approve: false })
  await api.act('ABCD2345', 'tok', 'quest', { step: 5, success: true })
  await api.act('ABCD2345', 'tok', 'assassinate', { step: 6, seat: 2 })
  await api.act('ABCD2345', 'tok', 'skip', { step: 7 })
  await api.act('ABCD2345', 'tok', 'abort', { step: 8 })
  await api.act('ABCD2345', 'tok', 'rematch', { step: 9 })
  assert.deepEqual(calls.map(({ url, method, auth, body }) => [url.split('/').pop(), method, auth, body]), [
    ['team', 'POST', 'Bearer tok', { step: 3, seats: [1, 2] }],
    ['vote', 'POST', 'Bearer tok', { step: 4, approve: false }],
    ['quest', 'POST', 'Bearer tok', { step: 5, success: true }],
    ['assassinate', 'POST', 'Bearer tok', { step: 6, seat: 2 }],
    ['skip', 'POST', 'Bearer tok', { step: 7 }],
    ['abort', 'POST', 'Bearer tok', { step: 8 }],
    ['rematch', 'POST', 'Bearer tok', { step: 9 }]
  ])
  await assert.rejects(() => api.act('ABCD2345', 'tok', 'kick', {}), /Unknown action/)
  assert.equal(calls.length, 7)
})
