// Test table only: lets the table page drive one phone frame, and plays it as a bot.
// Messages carry commands in and public facts out; a seat token never leaves the frame.
import { botMove } from './bot.js'

const REPEAT_MS = 5000

export function attachTableSeat(slot, hooks) {
  let bot = false
  let timer = null
  let last = { key: '', at: 0 }
  // What the bot decided and why, for looking into a stuck table from the browser console.
  const trail = (window.__botTrail = [])
  const note = (what) => { trail.push(`${new Date().toISOString().slice(11, 23)} ${what}`); if (trail.length > 60) trail.shift() }

  const post = (message) => window.parent.postMessage({ source: 'avalon-seat', slot, ...message }, location.origin)

  function report() {
    const view = hooks.view()
    const me = view?.players?.find((player) => player.id === view.playerId)
    post({
      type: 'status', bot, code: hooks.roomCode(), name: me?.name ?? '', phase: view?.phase ?? '',
      stage: view?.game?.stage ?? '', host: !!me?.isHost, ready: !!me?.ready, conn: hooks.conn()
    })
  }

  async function perform(move) {
    if (move.type === 'ready') await hooks.toggleReady()
    else if (move.type === 'start') await hooks.start()
    else await hooks.act(move.type, move.body)
  }

  // A pending turn is kept: updates from the other seats would otherwise keep pushing it back.
  function think() {
    if (!bot || timer) return
    note('think')
    timer = setTimeout(() => {
      timer = null
      if (!bot) return
      if (hooks.busy() || hooks.conn() !== 'live') { note(`wait busy=${hooks.busy()} conn=${hooks.conn()}`); return think() }
      // Only what this seat's own connection delivered goes in.
      const move = botMove(hooks.view(), hooks.live())
      note(`${hooks.view()?.phase}/${hooks.view()?.game?.stage ?? '-'} -> ${move ? move.type : 'none'}`)
      if (!move) return
      const key = JSON.stringify(move)
      if (key === last.key && Date.now() - last.at < REPEAT_MS) { note('repeat'); return think() }
      last = { key, at: Date.now() }
      perform(move)
    }, 700 + Math.random() * 900)
  }

  async function onMessage(event) {
    if (event.source !== window.parent || event.origin !== location.origin) return
    const message = event.data
    if (message?.target !== 'avalon-seat') return
    const view = hooks.view()
    const me = view?.players?.find((player) => player.id === view.playerId)
    switch (message.cmd) {
      case 'create': await hooks.create(message.name, message.table === 'square' ? 'square' : 'round'); break
      case 'join': await hooks.join(message.code, message.name); break
      case 'bot':
        bot = !!message.on
        if (!bot) { clearTimeout(timer); timer = null }
        think()
        break
      case 'ready': if (view?.phase === 'lobby' && me && !me.ready) await hooks.toggleReady(); break
      case 'start': if (view?.phase === 'lobby' && me?.isHost) await hooks.start(); break
      case 'rematch':
        if (me?.isHost && view?.game?.stage === 'over') await hooks.act('rematch', { step: view.game.step })
        break
      default: return
    }
    report()
  }

  window.addEventListener('message', onMessage)
  post({ type: 'hello' })
  report()

  return {
    update() {
      report()
      think()
    },
    detach() {
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
    }
  }
}
