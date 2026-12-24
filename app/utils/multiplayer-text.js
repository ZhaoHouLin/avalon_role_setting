const GENERIC = { title: '發生錯誤', next: '請再試一次' }

const ROOM_GONE = {
  title: '找不到這個房間',
  next: '房間可能已經過期（6 小時沒人動作會清掉），請確認房碼或請房主重開一間'
}

// Matched on the backend's English message; the screen never shows that message itself.
const BY_MESSAGE = {
  'Room not found': ROOM_GONE,
  'Room is full': { title: '房間已滿（最多 10 人）', next: '請房主另開一間' },
  'Name already in use': { title: '這個名字有人用了', next: '換一個名字再試' },
  'Somebody is already claiming this seat': { title: '已經有人在申請這個座位', next: '2 分鐘後再試，或請大家看清楚是誰在申請' },
  'You already have a seat': { title: '你在這房已經有座位', next: '不能再申請別人的座位' },
  'Only a connected player can approve': { title: '你目前沒有連線', next: '等畫面顯示「已連線」再按同意' },
  'The game has moved on': { title: '這一步已經過了', next: '畫面已經更新，請看現在輪到誰' },
  'Already voted': { title: '你已經投過了', next: '投票送出後不能改' },
  'Already played': { title: '你已經出過牌了', next: '任務牌送出後不能改' },
  'Too early to skip': { title: '還不能略過', next: '房主等滿 3 分鐘、其他人等滿 6 分鐘才能略過' },
  'Not a possible target': { title: '不能選這位', next: '請選另一位' },
  'Good players cannot fail a quest': { title: '正義方只能出成功', next: '請改按「成功」' },
  'The game is not over yet': { title: '這一局還沒結束', next: '結束後才能再玩一場' },
  'order must list every player exactly once': { title: '座位沒有換成', next: '剛好有人進出房間，畫面已經更新，請再點一次' },
  'Only the host can change the seats': { title: '只有房主可以調整座位', next: '請房主調整' },
  'Only the host can change the rules': { title: '只有房主可以改角色和規則', next: '請房主設定' },
  'The roles do not fit the players': { title: '角色和人數對不上', next: '請房主照設定欄的說明調整勾選的角色' },
  'This Lancelot must fail': { title: '你現在一定要出失敗', next: '這個玩法裡，邪惡的藍斯洛特出任務只能出失敗' },
  'Only the holder of the Lady of the Lake can do this': { title: '湖中女神不在你手上', next: '畫面已經更新，請看現在是誰拿著' }
}

export function explain(error, action) {
  const status = error?.status
  const message = error?.message
  if (status === 0) return { title: '連不上伺服器', next: '檢查網路後再試一次' }
  if (status === 429) return { title: '操作太頻繁', next: '請等一分鐘再試' }
  if (status === 400 && /1 to 24 characters/.test(message)) return { title: '名字要 1 到 24 個字', next: '改一下名字再試' }
  if (status === 400 && /^The team needs \d+ different seats$/.test(message)) return { title: '隊伍人數不對', next: '請選剛好規定的人數，不能重複' }
  if (status === 409 && message === 'Game already started' && action === 'join') {
    return { title: '這局已經開始', next: '如果你原本就在這房，請用「我換了手機」接回座位' }
  }
  if (status === 409 && message === 'Game already started' && action === 'rules') {
    return { title: '遊戲已經開始', next: '角色和規則要在大廳、開始前設定' }
  }
  if (status === 409 && message === 'Game already started' && action === 'seats') {
    return { title: '遊戲已經開始', next: '座位要在大廳、開始前調整' }
  }
  if (status === 403 && action === 'claim-code') {
    return { title: '這個 QR code 不能用了', next: '它只能用一次、2 分鐘內有效。請在舊手機上重新產生' }
  }
  if (status === 403 && action === 'poll') {
    return { title: '申請已經失效', next: '可能是本人回到座位、超過 2 分鐘，或申請被取消。可以重新申請' }
  }
  if (status === 409 && message === 'Player is not offline') {
    if (action === 'claim-seat') return { title: '這個座位還連著', next: '請用原本的手機按「換手機」；剛斷線要等 2 分鐘' }
    if (action === 'kick') return { title: '這位玩家還在線上', next: '只能移除離線的玩家' }
  }
  return (Object.hasOwn(BY_MESSAGE, message) && BY_MESSAGE[message]) || GENERIC
}

const CLOSES = {
  4000: { title: '這個座位在別的分頁或裝置開啟了', next: '要在這裡繼續，按「在這裡繼續」' },
  4001: { title: '這個座位已經換到另一支手機', next: '這支手機已登出；要回到座位請用新手機' },
  4401: { title: '你已經不在這個房間', next: '可以重新加入' },
  4404: { title: '房間已經結束', next: '請回首頁重新開一間' },
  // Not a close code: this phone left the game itself.
  left: { title: '你離開了這一局', next: '其他人看得到你離開了，遊戲照離線處理。要回來，按「回到這一局」' }
}

export const explainClose = (code) => CLOSES[code] ?? GENERIC

const STAGES = { team: '組隊', vote: '投票', quest: '出任務', assassin: '刺殺', lady: '湖中女神' }

export function notice(item) {
  const { type, name } = item ?? {}
  switch (type) {
    case 'host-changed': return `${name} 成為新的房主`
    case 'leader-skipped': return `${name} 離線，隊長換給下一位`
    case 'lady-skipped': return `${name} 離線，這次湖中女神不查`
    case 'left': return `${name} 離開了`
    case 'kicked': return `${name} 被移出房間`
    case 'seats-changed': return `${name} 調整了座位，請照桌上的位置坐`
    case 'aborted': return `${name} 中止了這一局`
    case 'skipped': return `${name} 略過了${STAGES[item.stage] ?? '這一步'}`
    case 'seat-moved': return item.by?.length ? `${name} 換了手機，由 ${item.by.join('、')} 同意` : `${name} 用 QR code 換手機`
    default: return ''
  }
}
