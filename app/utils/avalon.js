const makeRole = (id, name, allegiance, description) => ({ id, name, allegiance, description })

const merlin = makeRole('merlin', '梅林', 'good', '知道多數邪惡陣營玩家的位置；莫德雷德不在他的視野內。')
const percival = makeRole('percival', '派西維爾', 'good', '會看到梅林與莫甘娜的位置，但無法分辨誰是真正的梅林。')
const loyal = makeRole('loyal', '亞瑟的忠臣', 'good', '沒有額外資訊，與正義陣營一起完成任務。')
const mordred = makeRole('mordred', '莫德雷德', 'evil', '邪惡陣營成員；梅林看不到莫德雷德。')
const morgana = makeRole('morgana', '莫甘娜', 'evil', '邪惡陣營成員；在派西維爾眼中會偽裝成梅林。')
const assassin = makeRole('assassin', '刺客', 'evil', '邪惡陣營成員；若正義完成三次任務，最後可刺殺梅林。')
const oberon = makeRole('oberon', '奧伯倫', 'evil', '邪惡陣營成員，但不會認識其他邪惡玩家，其他邪惡玩家也看不到他。')

export const ROLE_SETS = Object.freeze({
  5: Object.freeze([merlin, percival, loyal, morgana, assassin]),
  6: Object.freeze([merlin, percival, loyal, loyal, morgana, assassin]),
  7: Object.freeze([merlin, percival, loyal, loyal, morgana, assassin, oberon]),
  8: Object.freeze([merlin, percival, loyal, loyal, loyal, mordred, morgana, assassin]),
  9: Object.freeze([merlin, percival, loyal, loyal, loyal, loyal, mordred, morgana, assassin]),
  10: Object.freeze([merlin, percival, loyal, loyal, loyal, loyal, mordred, morgana, assassin, oberon])
})

export function getKnowledge(roleId, roles) {
  const seatOf = id => roles.find(role => role.id === id)?.seat
  if (roleId === 'merlin') {
    return roles.filter(role => role.allegiance === 'evil' && role.id !== 'mordred').map(role => role.seat)
  }
  if (roleId === 'percival') return ['merlin', 'morgana'].map(seatOf).filter(Boolean)
  if (roleId === 'oberon') return []
  if (['assassin', 'morgana', 'mordred'].includes(roleId)) {
    return roles.filter(role => role.allegiance === 'evil' && role.id !== roleId && role.id !== 'oberon').map(role => role.seat)
  }
  return []
}

export function dealRoles(playerCount, random = Math.random) {
  const template = ROLE_SETS[playerCount]
  if (!template) throw new RangeError('玩家人數需為 5 到 10 人。')
  const roles = template.map(role => ({ ...role, hint: '' }))
  for (let i = roles.length - 1; i > 0; i -= 1) {
    const value = random()
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('random 必須回傳大於等於 0 且小於 1 的數值。')
    const j = Math.floor(value * (i + 1))
    ;[roles[i], roles[j]] = [roles[j], roles[i]]
  }
  roles.forEach((role, index) => { role.seat = index + 1 })
  for (const role of roles) {
    const knownSeats = getKnowledge(role.id, roles)
    if (knownSeats.length) role.hint = `你知道的座位：${knownSeats.sort((a, b) => a - b).join('、')}`
  }
  return roles
}
