const makeRole = (id, name, allegiance, description) => Object.freeze({ id, name, allegiance, description })

const merlin = makeRole('merlin', '梅林', 'good', '知道多數邪惡陣營玩家的位置；莫德雷德不在他的視野內。')
const percival = makeRole('percival', '派西維爾', 'good', '會看到梅林與莫甘娜的位置，但無法分辨誰是真正的梅林。')
const loyal = makeRole('loyal', '亞瑟的忠臣', 'good', '沒有額外資訊，與正義陣營一起完成任務。')
const mordred = makeRole('mordred', '莫德雷德', 'evil', '邪惡陣營成員；梅林看不到莫德雷德。')
const morgana = makeRole('morgana', '莫甘娜', 'evil', '邪惡陣營成員；在派西維爾眼中會偽裝成梅林。')
const assassin = makeRole('assassin', '刺客', 'evil', '邪惡陣營成員；若正義完成三次任務，最後可刺殺梅林。')
const oberon = makeRole('oberon', '奧伯倫', 'evil', '邪惡陣營成員，但不會認識其他邪惡玩家，其他邪惡玩家也看不到他。')
const minion = makeRole('minion', '莫德雷德的爪牙', 'evil', '邪惡陣營成員，沒有特殊能力；認得其他壞人（奧伯倫除外），梅林也看得到你。')
const lancelotGood = makeRole('lancelot-good', '正義的藍斯洛特', 'good', '開局是正義陣營，不知道任何人的身分。翻到「換邊」時你會改成邪惡陣營，再翻到一次就換回來。')
const lancelotEvil = makeRole('lancelot-evil', '邪惡的藍斯洛特', 'evil', '開局是邪惡陣營。其他壞人和梅林看得到你，但你不知道其他壞人是誰。翻到「換邊」時你會改成正義陣營，再翻到一次就換回來。')

export const ROLES = Object.freeze(Object.fromEntries(
  [merlin, percival, loyal, mordred, morgana, assassin, oberon, minion, lancelotGood, lancelotEvil].map((role) => [role.id, role])
))

export const ROLE_SETS = Object.freeze({
  5: Object.freeze([merlin, percival, loyal, morgana, assassin]),
  6: Object.freeze([merlin, percival, loyal, loyal, morgana, assassin]),
  7: Object.freeze([merlin, percival, loyal, loyal, morgana, assassin, oberon]),
  8: Object.freeze([merlin, percival, loyal, loyal, loyal, mordred, morgana, assassin]),
  9: Object.freeze([merlin, percival, loyal, loyal, loyal, loyal, mordred, morgana, assassin]),
  10: Object.freeze([merlin, percival, loyal, loyal, loyal, loyal, mordred, morgana, assassin, oberon])
})

// Good and evil players by player count (rule book p. 2).
export const SIDE_COUNTS = Object.freeze({ 5: [3, 2], 6: [4, 2], 7: [4, 3], 8: [5, 3], 9: [6, 3], 10: [6, 4] })

// The roles a host may add; Merlin and the assassin are always in, and "lancelot" is the pair.
export const OPTIONAL_ROLES = Object.freeze(['percival', 'morgana', 'mordred', 'oberon', 'lancelot'])
export const LANCELOT_VARIANTS = Object.freeze([1, 2, 3])
const EVIL_OPTIONS = ['morgana', 'mordred', 'oberon']

export const OPTION_NAMES = Object.freeze({
  percival: '派西維爾', morgana: '莫甘娜', mordred: '莫德雷德', oberon: '奧伯倫', lancelot: '藍斯洛特（一好一壞）'
})
export const LANCELOT_NAMES = Object.freeze({ 1: '會換邊（翻牌）', 2: '換邊時間先公開', 3: '不換邊、兩人互相認識' })
export const LANCELOT_NOTES = Object.freeze({
  1: '第 3、4、5 次任務開始前各翻一張忠誠牌（5 張裡有 2 張「換邊」），翻到「換邊」兩位藍斯洛特交換陣營。',
  2: '開局就公開第 3、4、5 次任務前會不會換邊；邪惡的藍斯洛特出任務一定要出失敗。',
  3: '兩位藍斯洛特一開始就知道對方是誰，整場不換邊。'
})

// What the host has ticked so far, for a room of `count`: today's set until the host changes it.
export function defaultRoles(count) {
  const set = ROLE_SETS[count] ?? ROLE_SETS[5]
  return OPTIONAL_ROLES.filter((id) => set.some((role) => role.id === id))
}
export const defaultLady = (count) => count >= 7

// The rules a room plays by: what the host chose, otherwise the default for this many players.
export function resolveRules(count, stored = null) {
  const roles = Array.isArray(stored?.roles) ? OPTIONAL_ROLES.filter((id) => stored.roles.includes(id)) : defaultRoles(count)
  return {
    roles,
    lady: typeof stored?.lady === 'boolean' ? stored.lady : defaultLady(count),
    lancelot: LANCELOT_VARIANTS.includes(stored?.lancelot) ? stored.lancelot : 1,
    custom: { roles: Array.isArray(stored?.roles), lady: typeof stored?.lady === 'boolean' }
  }
}

// Every role in a game of `count` with these optional roles, good first; the empty places go to
// loyal servants and minions. `problem` says, in words for the table, why it cannot be played.
export function roleList(count, roles) {
  const sides = SIDE_COUNTS[count]
  if (!sides) return { ids: [], problem: '要 5 到 10 人才能開始' }
  const has = (id) => roles.includes(id)
  const good = ['merlin', ...(has('percival') ? ['percival'] : []), ...(has('lancelot') ? ['lancelot-good'] : [])]
  const evil = ['assassin', ...EVIL_OPTIONS.filter(has), ...(has('lancelot') ? ['lancelot-evil'] : [])]
  const [goodCount, evilCount] = sides
  if (evil.length > evilCount) {
    const names = evil.map((id) => ROLES[id].name).join('、')
    return { ids: [], problem: `${count} 人只有 ${evilCount} 個壞人，現在的邪惡角色有 ${evil.length} 個（${names}），請少勾 ${evil.length - evilCount} 個` }
  }
  if (good.length > goodCount) return { ids: [], problem: `${count} 人只有 ${goodCount} 個好人，請少勾 ${good.length - goodCount} 個正義角色` }
  while (good.length < goodCount) good.push('loyal')
  while (evil.length < evilCount) evil.push('minion')
  return { ids: [...good, ...evil], problem: null }
}

// The card a player holds: the Lancelots read differently when they know each other and never switch.
export function roleCard(id, lancelot = 1) {
  const role = ROLES[id]
  if (lancelot === 3 && id === 'lancelot-good') return { ...role, description: '正義陣營，整場不換邊。你知道另一位藍斯洛特（邪惡）是誰，其他人的身分你不知道。' }
  if (lancelot === 3 && id === 'lancelot-evil') return { ...role, description: '邪惡陣營，整場不換邊。其他壞人和梅林看得到你；你只知道另一位藍斯洛特（正義）是誰。' }
  if (lancelot === 2 && id === 'lancelot-evil') return { ...role, description: `${role.description}是邪惡陣營時，出任務一定要出失敗。` }
  if (lancelot === 2 && id === 'lancelot-good') return { ...role, description: `${role.description}換成邪惡陣營時，出任務一定要出失敗。` }
  return { ...role }
}

// Evil players who open their eyes together at night; Oberon and the evil Lancelot do not.
const EVIL_TEAM = new Set(['assassin', 'morgana', 'mordred', 'minion'])

// Whom the player in `seat` knows at the start, as seats. `roles` carry id, seat and allegiance at
// the start. It goes by seat, never by role: two minions (or loyal servants) are two people.
export function getKnowledge(seat, roles, { lancelot = 1 } = {}) {
  if (!Number.isInteger(seat)) throw new TypeError('getKnowledge takes a seat number')
  const self = roles.find((role) => role.seat === seat)
  if (!self) throw new RangeError(`No seat ${seat}`)
  const roleId = self.id
  // Only for roles a game has at most one of.
  const seatOf = (id) => roles.find((role) => role.id === id)?.seat
  if (roleId === 'merlin') {
    return roles.filter((role) => role.allegiance === 'evil' && role.id !== 'mordred').map((role) => role.seat)
  }
  if (roleId === 'percival') return ['merlin', 'morgana'].map(seatOf).filter(Boolean)
  if (EVIL_TEAM.has(roleId)) {
    return roles.filter((role) => role.allegiance === 'evil' && role.seat !== seat && role.id !== 'oberon').map((role) => role.seat)
  }
  if (lancelot === 3 && roleId === 'lancelot-good') return [seatOf('lancelot-evil')].filter(Boolean)
  if (lancelot === 3 && roleId === 'lancelot-evil') return [seatOf('lancelot-good')].filter(Boolean)
  return []
}

// One phone passed round the table. `roles` are the optional roles ticked; in-game rules stay at the table.
export function dealRoles(playerCount, random = Math.random, roles = defaultRoles(playerCount)) {
  if (!ROLE_SETS[playerCount]) throw new RangeError('玩家人數需為 5 到 10 人。')
  const { ids, problem } = roleList(playerCount, roles)
  if (problem) throw new RangeError(problem)
  const dealt = ids.map((id) => ({ ...roleCard(id), hint: '' }))
  for (let i = dealt.length - 1; i > 0; i -= 1) {
    const value = random()
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('random 必須回傳大於等於 0 且小於 1 的數值。')
    const j = Math.floor(value * (i + 1))
    ;[dealt[i], dealt[j]] = [dealt[j], dealt[i]]
  }
  dealt.forEach((role, index) => { role.seat = index + 1 })
  for (const role of dealt) {
    const knownSeats = getKnowledge(role.seat, dealt)
    if (knownSeats.length) role.hint = `你知道的座位：${knownSeats.sort((a, b) => a - b).join('、')}`
  }
  return dealt
}
