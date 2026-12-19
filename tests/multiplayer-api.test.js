import test from 'node:test'
import assert from 'node:assert/strict'
import { createMultiplayerApi } from '../app/utils/multiplayer.js'

test('creates and joins rooms with the documented API request shapes', async () => {
  const calls = []
  const api = createMultiplayerApi('https://rooms.example', async (url, options) => {
    calls.push({ url, options })
    return Response.json({ roomCode: 'ABCD2345' }, { status: 201 })
  })

  await api.createRoom('Host')
  await api.joinRoom('ABCD2345', 'Guest')
  await api.createRoom('Host', 'square')

  assert.equal(calls[0].url, 'https://rooms.example/api/rooms')
  assert.equal(calls[0].options.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].options.body), { hostName: 'Host' })
  assert.equal(calls[1].url, 'https://rooms.example/api/rooms/ABCD2345/join')
  assert.deepEqual(JSON.parse(calls[1].options.body), { name: 'Guest' })
  assert.deepEqual(JSON.parse(calls[2].options.body), { hostName: 'Host', table: 'square' })
})

test('sends bearer authorization only for player-specific operations', async () => {
  const calls = []
  const api = createMultiplayerApi('https://rooms.example', async (url, options = {}) => {
    calls.push({ url, options })
    return Response.json({ phase: 'playing' })
  })

  await api.getRoom('ABCD2345')
  await api.setReady('ABCD2345', 'secret-session', true)
  await api.startGame('ABCD2345', 'secret-session')
  await api.getMyRole('ABCD2345', 'secret-session')

  assert.equal(calls[0].options.headers?.Authorization, undefined)
  assert.equal(calls[1].options.headers.Authorization, 'Bearer secret-session')
  assert.deepEqual(JSON.parse(calls[1].options.body), { ready: true })
  assert.equal(calls[2].options.headers.Authorization, 'Bearer secret-session')
  assert.equal(calls[3].options.headers.Authorization, 'Bearer secret-session')
})

test('reports configuration and server errors without exposing tokens', async () => {
  const unconfigured = createMultiplayerApi('')
  await assert.rejects(() => unconfigured.createRoom('Host'), /not configured/)

  const api = createMultiplayerApi('https://rooms.example', async () =>
    Response.json({ error: 'Room not found' }, { status: 404 }))
  await assert.rejects(() => api.getRoom('ABCD2345'), (error) => {
    assert.equal(error.status, 404)
    assert.equal(error.message, 'Room not found')
    return true
  })
})
