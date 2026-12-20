const ROOM_CODE = /^[A-HJ-NP-Z2-9]{8}$/

export function normalizeRoomCode(text) {
  if (typeof text !== 'string') return null
  const code = text.replace(/[\s-]/g, '').toUpperCase()
  return ROOM_CODE.test(code) ? code : null
}

export const joinUrl = (origin, baseURL, code) => `${origin}${baseURL}play/?room=${code}`

// The move code lives after the hash so that it is never sent to a server.
export const moveUrl = (origin, baseURL, code, moveCode) => `${joinUrl(origin, baseURL, code)}#move=${moveCode}`

// Offset to add to this phone's clock to get server time.
export const serverClock = (serverNow, localNow = Date.now()) => serverNow - localNow

export function secondsLeft(until, offset, localNow = Date.now()) {
  return Math.max(0, Math.ceil((until - (localNow + offset)) / 1000))
}

// true, false only when the server says there is no such room, null when it cannot tell.
export async function roomExists(api, code) {
  try {
    await api.getRoom(code)
    return true
  } catch (error) {
    return error?.status === 404 ? false : null
  }
}

// A seat claim lasts 2 minutes on the server and its answer carries no server time,
// so the time it was made is read off its expiry.
const CLAIM_MS = 2 * 60 * 1000
export const claimClock = (expiresAt, localNow = Date.now()) => expiresAt - CLAIM_MS - localNow

const GAME_ACTIONS = ['team', 'vote', 'quest', 'assassinate', 'lady', 'skip', 'abort', 'rematch']

function failure(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

export function createMultiplayerApi(baseUrl, fetchImpl = (...args) => fetch(...args)) {
  async function request(method, path, { token, body } = {}) {
    if (!baseUrl) throw failure(0, 'Multiplayer API is not configured')
    const headers = {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (token) headers.Authorization = `Bearer ${token}`
    let response
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
    } catch {
      // The original error may quote the request, so it is not passed on.
      throw failure(0, 'Network error')
    }
    let data = null
    try { data = await response.json() } catch { /* an empty or non-JSON body */ }
    if (!response.ok) throw failure(response.status, typeof data?.error === 'string' ? data.error : 'Request failed')
    return { status: response.status, data }
  }

  const room = (code, suffix = '') => `/api/rooms/${encodeURIComponent(code)}${suffix}`
  const post = async (code, suffix, token, body = {}) => (await request('POST', room(code, suffix), { token, body })).data

  function splitToken({ token, ...state }) {
    return { token, state }
  }

  return {
    createRoom: async (name, table) => (await request('POST', '/api/rooms', { body: table ? { hostName: name, table } : { hostName: name } })).data,
    joinRoom: (code, name) => post(code, '/join', '', { name }),
    getRoom: async (code) => (await request('GET', room(code))).data,
    setReady: (code, token, ready) => post(code, '/ready', token, { ready }),
    startGame: (code, token) => post(code, '/start', token),
    getMyRole: async (code, token) => (await request('GET', room(code, '/me'), { token })).data,
    leaveRoom: (code, token) => post(code, '/leave', token),
    kickPlayer: (code, token, playerId) => post(code, '/kick', token, { playerId }),
    // The host sends the whole new order, every player exactly once.
    // The host's choice of roles and rules for the next game; null means the usual for the room's size.
    setRules: (code, token, rules) => post(code, '/rules', token, rules),
    moveSeats: (code, token, order, spots) => post(code, '/seats', token, spots ? { order, spots } : { order }),
    transferSeat: (code, token) => post(code, '/transfer', token),
    // The new phone has no session yet, so nothing is sent as credentials.
    claimWithCode: async (code, moveCode) => splitToken(await post(code, '/claim', '', { code: moveCode })),
    // A phone that already holds a seat here sends it, so the backend can refuse with 409.
    requestSeat: (code, playerId, token) => post(code, '/claim', token, { playerId }),
    pollSeat: async (code, claim, key) => {
      const { status, data } = await request('POST', room(code, '/claim'), { body: { claim, key } })
      if (status === 202) return { done: false, approvals: data.approvals, needed: data.needed, expiresAt: data.expiresAt }
      return { done: true, ...splitToken(data) }
    },
    approveClaim: (code, token, claim) => post(code, '/claim/approve', token, { claim }),
    // Game actions: the body carries the step and the action's own field.
    act: async (code, token, type, body) => {
      if (!GAME_ACTIONS.includes(type)) throw failure(0, 'Unknown action')
      return post(code, `/${type}`, token, body)
    }
  }
}
