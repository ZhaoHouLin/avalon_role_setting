// Storage can be missing, full or blocked (private mode); every failure means "no seat".
// A space keeps several seats in one browser apart (the test table's phones).
export function createSeatStore(storage, space = '') {
  const PREFIX = `avalon-seat:${space}`
  const LAST = `${PREFIX}last`
  const read = (key) => {
    try { return storage?.getItem(key) ?? null } catch { return null }
  }
  const write = (key, value) => {
    try { storage?.setItem(key, value) } catch { /* the seat just will not be remembered */ }
  }
  const remove = (key) => {
    try { storage?.removeItem(key) } catch { /* nothing to undo */ }
  }

  return {
    save(code, { token, playerId }) {
      write(`${PREFIX}${code}`, JSON.stringify({ token, playerId }))
      write(LAST, code)
    },
    load(code) {
      const text = read(`${PREFIX}${code}`)
      if (!text) return null
      try {
        const seat = JSON.parse(text)
        return typeof seat?.token === 'string' && typeof seat?.playerId === 'string'
          ? { token: seat.token, playerId: seat.playerId }
          : null
      } catch {
        return null
      }
    },
    forget(code) {
      remove(`${PREFIX}${code}`)
      if (read(LAST) === code) remove(LAST)
    },
    last() {
      return read(LAST) || null
    }
  }
}
