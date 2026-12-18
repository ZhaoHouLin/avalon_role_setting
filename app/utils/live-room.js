const PING_MS = 25_000
const RETRY_MS = [1000, 2000, 4000, 8000, 15_000]
// The server closes with these when reconnecting cannot help or would fight another connection.
const FINAL_CLOSES = [4000, 4001, 4401, 4404]

export function connectRoom(
  { baseUrl, code, token, playerId, onState, onStatus, onEnd, checkRoom },
  { WebSocketImpl = WebSocket, setTimeout: later = setTimeout, clearTimeout: cancel = clearTimeout } = {}
) {
  const url = `${baseUrl.replace(/^http/, 'ws')}/api/rooms/${encodeURIComponent(code)}/ws`
  let stopped = false
  let current = null
  let pingTimer = null
  let retryTimer = null
  let attempt = 0
  let checks = 0

  function detach() {
    cancel(pingTimer)
    cancel(retryTimer)
    pingTimer = null
    retryTimer = null
    const old = current
    current = null
    if (old) {
      try { old.close(1000) } catch { /* already closed */ }
    }
  }

  function scheduleRetry() {
    onStatus('retrying')
    const wait = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]
    attempt += 1
    retryTimer = later(() => {
      retryTimer = null
      open()
    }, wait)
  }

  function ping(ws) {
    pingTimer = later(() => {
      if (current !== ws) return
      try { ws.send('ping') } catch { /* the close event follows */ }
      ping(ws)
    }, PING_MS)
  }

  // A refused handshake reaches the browser only as 1006, the same as a lost network.
  // Whether the room still exists is asked over HTTP; only a clear "not found" ends it.
  function askThenRetry() {
    const asking = ++checks
    Promise.resolve()
      .then(() => checkRoom())
      .catch(() => null)
      .then((exists) => {
        if (stopped || asking !== checks || current) return
        if (exists === false) onEnd(4404)
        else scheduleRetry()
      })
  }

  function open() {
    checks += 1
    onStatus('connecting')
    let ws
    try {
      ws = new WebSocketImpl(url)
    } catch {
      scheduleRetry()
      return
    }
    current = ws
    let live = false
    let opened = false

    ws.onopen = () => {
      if (current !== ws) return
      opened = true
      // The token goes in the first message, never in the address.
      ws.send(JSON.stringify({ type: 'hello', token }))
      ping(ws)
    }
    ws.onmessage = (event) => {
      if (current !== ws) return
      let message
      try { message = JSON.parse(event.data) } catch { return }
      if (message?.type !== 'state') return
      if (message.state?.playerId !== playerId) {
        detach()
        onEnd('mismatch')
        return
      }
      attempt = 0
      if (!live) {
        live = true
        onStatus('live')
      }
      onState(message)
    }
    ws.onclose = (event) => {
      if (current !== ws) return
      current = null
      cancel(pingTimer)
      pingTimer = null
      if (FINAL_CLOSES.includes(event.code)) onEnd(event.code)
      else if (!opened && checkRoom) askThenRetry()
      else scheduleRetry()
    }
  }

  open()

  return {
    close() {
      stopped = true
      detach()
    },
    retry() {
      if (stopped) return
      detach()
      open()
    }
  }
}
