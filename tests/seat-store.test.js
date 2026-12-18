import test from 'node:test'
import assert from 'node:assert/strict'
import { createSeatStore } from '../app/utils/seat-store.js'

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
    removeItem: (key) => { data.delete(key) }
  }
}

test('saves a seat under avalon-seat:<code> and remembers the last room', () => {
  const storage = fakeStorage()
  const store = createSeatStore(storage)
  store.save('ABCD2345', { token: 't1', playerId: 'p1' })
  assert.deepEqual(JSON.parse(storage.data.get('avalon-seat:ABCD2345')), { token: 't1', playerId: 'p1' })
  assert.equal(storage.data.get('avalon-seat:last'), 'ABCD2345')
  assert.deepEqual(store.load('ABCD2345'), { token: 't1', playerId: 'p1' })
  assert.equal(store.last(), 'ABCD2345')
})

test('last follows the most recent save, and load of an unknown room is null', () => {
  const store = createSeatStore(fakeStorage())
  store.save('ABCD2345', { token: 't1', playerId: 'p1' })
  store.save('WXYZ6789', { token: 't2', playerId: 'p2' })
  assert.equal(store.last(), 'WXYZ6789')
  assert.equal(store.load('EEEE2222'), null)
})

test('forget removes the seat and clears last only when it pointed at that room', () => {
  const storage = fakeStorage()
  const store = createSeatStore(storage)
  store.save('ABCD2345', { token: 't1', playerId: 'p1' })
  store.save('WXYZ6789', { token: 't2', playerId: 'p2' })
  store.forget('ABCD2345')
  assert.equal(store.load('ABCD2345'), null)
  assert.equal(store.last(), 'WXYZ6789')
  store.forget('WXYZ6789')
  assert.equal(store.last(), null)
  assert.deepEqual([...storage.data.keys()], [])
})

test('damaged content counts as no seat', () => {
  const storage = fakeStorage({
    'avalon-seat:AAAA2222': '{not json',
    'avalon-seat:BBBB2222': '"just a string"',
    'avalon-seat:CCCC2222': JSON.stringify({ token: 5, playerId: 'p' }),
    'avalon-seat:DDDD2222': JSON.stringify({ token: 't' }),
    'avalon-seat:last': ''
  })
  const store = createSeatStore(storage)
  for (const code of ['AAAA2222', 'BBBB2222', 'CCCC2222', 'DDDD2222']) assert.equal(store.load(code), null)
  assert.equal(store.last(), null)
})

test('a storage that throws never makes the store throw', () => {
  const broken = {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('full') },
    removeItem() { throw new Error('denied') }
  }
  const store = createSeatStore(broken)
  assert.doesNotThrow(() => store.save('ABCD2345', { token: 't', playerId: 'p' }))
  assert.equal(store.load('ABCD2345'), null)
  assert.equal(store.last(), null)
  assert.doesNotThrow(() => store.forget('ABCD2345'))
})

test('a missing storage behaves as an empty one', () => {
  const store = createSeatStore(null)
  assert.doesNotThrow(() => store.save('ABCD2345', { token: 't', playerId: 'p' }))
  assert.equal(store.load('ABCD2345'), null)
  assert.equal(store.last(), null)
})
