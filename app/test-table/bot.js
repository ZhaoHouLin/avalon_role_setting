// Test table only: what a bot seat does next, decided from its own state message.
import { candidates, ladyChoices, mySeat } from '../utils/game-guide.js'

const pickOne = (list, random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))]

export function botMove(view, _live = null, random = Math.random) {
  if (!view) return null
  const me = mySeat(view)
  const players = view.players
  if (view.phase === 'lobby') {
    if (!players[me - 1]?.ready) return { type: 'ready' }
    const full = players.length >= 5 && players.length <= 10 && players.every((player) => player.ready)
    return players[me - 1]?.isHost && full ? { type: 'start' } : null
  }
  const game = view.game
  if (view.phase !== 'playing' || !game) return null
  const step = game.step
  // The side a Lancelot is on can change during the game; the game says which it is now.
  const evil = (game.side ?? view.role?.allegiance) === 'evil'
  const mustFail = evil && game.lancelot?.variant === 2 && !!view.role?.id?.startsWith('lancelot-')
  switch (game.stage) {
    case 'team': {
      if (game.leader !== me) return null
      const seats = [me]
      const others = players.map((_, index) => index + 1).filter((seat) => seat !== me)
      while (seats.length < game.teamSize) {
        const seat = pickOne(others, random)
        others.splice(others.indexOf(seat), 1)
        seats.push(seat)
      }
      return { type: 'team', body: { step, seats } }
    }
    case 'vote':
      if (game.voted.includes(me)) return null
      return { type: 'vote', body: { step, approve: game.rejects >= 4 || game.team.includes(me) || random() < 0.5 } }
    case 'quest':
      if (!game.team.includes(me) || game.played.includes(me)) return null
      return { type: 'quest', body: { step, success: !mustFail && (!evil || random() >= 0.5) } }
    case 'lady':
      if (game.lady?.holder !== me) return null
      return { type: 'lady', body: { step, seat: pickOne(ladyChoices(game, players.length), random) } }
    case 'assassin':
      if (!game.canAssassinate) return null
      return { type: 'assassinate', body: { step, seat: pickOne(candidates(view), random) } }
    default:
      return null
  }
}
