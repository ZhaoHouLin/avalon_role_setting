import test from 'node:test'
import assert from 'node:assert/strict'
import { explain, explainClose, notice } from '../app/utils/multiplayer-text.js'

const err = (status, message = '') => Object.assign(new Error(message), { status })

const cases = [
  [err(0, 'Network error'), 'create', '連不上伺服器', '檢查網路後再試一次'],
  [err(429, 'Too many requests'), 'join', '操作太頻繁', '請等一分鐘再試'],
  [err(404, 'Room not found'), 'join', '找不到這個房間', '房間可能已經過期（6 小時沒人動作會清掉），請確認房碼或請房主重開一間'],
  [err(409, 'Room is full'), 'join', '房間已滿（最多 10 人）', '請房主另開一間'],
  [err(409, 'Game already started'), 'join', '這局已經開始', '如果你原本就在這房，請用「我換了手機」接回座位'],
  [err(409, 'Name already in use'), 'join', '這個名字有人用了', '換一個名字再試'],
  [err(400, 'Name must be 1 to 24 characters'), 'join', '名字要 1 到 24 個字', '改一下名字再試'],
  [err(400, 'Host name must be 1 to 24 characters'), 'create', '名字要 1 到 24 個字', '改一下名字再試'],
  [err(400, 'order must list every player exactly once'), 'seats', '座位沒有換成', '剛好有人進出房間，畫面已經更新，請再點一次'],
  [err(403, 'Only the host can change the seats'), 'seats', '只有房主可以調整座位', '請房主調整'],
  [err(409, 'Game already started'), 'seats', '遊戲已經開始', '座位要在大廳、開始前調整'],
  [err(403, 'Invalid code'), 'claim-code', '這個 QR code 不能用了', '它只能用一次、2 分鐘內有效。請在舊手機上重新產生'],
  [err(409, 'Player is not offline'), 'claim-seat', '這個座位還連著', '請用原本的手機按「換手機」；剛斷線要等 2 分鐘'],
  [err(409, 'Somebody is already claiming this seat'), 'claim-seat', '已經有人在申請這個座位', '2 分鐘後再試，或請大家看清楚是誰在申請'],
  [err(409, 'You already have a seat'), 'claim-seat', '你在這房已經有座位', '不能再申請別人的座位'],
  [err(403, 'Invalid claim'), 'poll', '申請已經失效', '可能是本人回到座位、超過 2 分鐘，或申請被取消。可以重新申請'],
  [err(409, 'Only a connected player can approve'), 'approve', '你目前沒有連線', '等畫面顯示「已連線」再按同意'],
  [err(500, 'Internal error'), 'start', '發生錯誤', '請再試一次'],
  [err(409, 'All players must be ready'), 'start', '發生錯誤', '請再試一次']
]

for (const [error, action, title, next] of cases) {
  test(`explain ${error.status} ${error.message} during ${action}`, () => {
    assert.deepEqual(explain(error, action), { title, next })
  })
}

test('the same 403 reads differently for a move code and for a seat request', () => {
  assert.equal(explain(err(403, 'Invalid code'), 'claim-code').title, '這個 QR code 不能用了')
  assert.equal(explain(err(403, 'Invalid claim'), 'poll').title, '申請已經失效')
  assert.equal(explain(err(403, 'Only the host can start the game'), 'start').title, '發生錯誤')
})

test('an unknown error shows no English from the backend', () => {
  const text = explain(err(418, 'I am a teapot'), 'start')
  assert.equal(JSON.stringify(text).includes('teapot'), false)
  assert.deepEqual(explain(undefined, 'start'), { title: '發生錯誤', next: '請再試一次' })
})

test('explainClose tells what each close code means', () => {
  assert.deepEqual(explainClose(4000), { title: '這個座位在別的分頁或裝置開啟了', next: '要在這裡繼續，按「在這裡繼續」' })
  assert.deepEqual(explainClose(4001), { title: '這個座位已經換到另一支手機', next: '這支手機已登出；要回到座位請用新手機' })
  assert.deepEqual(explainClose(4401), { title: '你已經不在這個房間', next: '可以重新加入' })
  assert.deepEqual(explainClose(4404), { title: '房間已經結束', next: '請回首頁重新開一間' })
  assert.deepEqual(explainClose('mismatch'), { title: '發生錯誤', next: '請再試一次' })
})

test('notice turns each kind of server notice into one sentence', () => {
  assert.equal(notice({ at: 1, type: 'host-changed', name: '小明' }), '小明 成為新的房主')
  assert.equal(notice({ at: 1, type: 'leader-skipped', name: '小明' }), '小明 離線，隊長換給下一位')
  assert.equal(notice({ at: 1, type: 'left', name: '小明' }), '小明 離開了')
  assert.equal(notice({ at: 1, type: 'kicked', name: '小明' }), '小明 被移出房間')
  assert.equal(notice({ at: 1, type: 'seats-changed', name: '小明' }), '小明 調整了座位，請照桌上的位置坐')
  assert.equal(notice({ at: 1, type: 'aborted', name: '小明' }), '小明 中止了這一局')
  assert.equal(notice({ at: 1, type: 'skipped', name: '小明', stage: 'vote' }), '小明 略過了投票')
  assert.equal(notice({ at: 1, type: 'skipped', name: '小明', stage: 'team' }), '小明 略過了組隊')
  assert.equal(notice({ at: 1, type: 'skipped', name: '小明', stage: 'quest' }), '小明 略過了出任務')
  assert.equal(notice({ at: 1, type: 'skipped', name: '小明', stage: 'assassin' }), '小明 略過了刺殺')
})

test('notice for a moved seat names who approved, or says a QR code was used', () => {
  assert.equal(notice({ at: 1, type: 'seat-moved', name: '小明', by: ['阿華', '小美'] }), '小明 換了手機，由 阿華、小美 同意')
  assert.equal(notice({ at: 1, type: 'seat-moved', name: '小明', by: [] }), '小明 用 QR code 換手機')
})

test('notice gives an empty sentence for a kind it does not know', () => {
  assert.equal(notice({ at: 1, type: 'something-new', name: '小明' }), '')
})

const gameCases = [
  [err(409, 'The game has moved on'), 'vote', '這一步已經過了', '畫面已經更新，請看現在輪到誰'],
  [err(409, 'Already voted'), 'vote', '你已經投過了', '投票送出後不能改'],
  [err(409, 'Already played'), 'quest', '你已經出過牌了', '任務牌送出後不能改'],
  [err(409, 'Too early to skip'), 'skip', '還不能略過', '房主等滿 3 分鐘、其他人等滿 6 分鐘才能略過'],
  [err(400, 'Not a possible target'), 'assassinate', '不能選這位', '請選另一位'],
  [err(400, 'The team needs 3 different seats'), 'team', '隊伍人數不對', '請選剛好規定的人數，不能重複'],
  [err(409, 'The game is not over yet'), 'rematch', '這一局還沒結束', '結束後才能再玩一場']
]
for (const [error, action, title, next] of gameCases) {
  test(`explain ${error.status} ${error.message} during ${action}`, () => {
    assert.deepEqual(explain(error, action), { title, next })
  })
}

test('a good player who tries to fail a quest is answered without naming any side but their own', () => {
  assert.deepEqual(explain(err(403, 'Good players cannot fail a quest'), 'quest'), { title: '正義方只能出成功', next: '請改按「成功」' })
})

test('leaving a game says so, and how to come back', () => {
  const left = explainClose('left')
  assert.equal(left.title, '你離開了這一局')
  assert.match(left.next, /回到這一局/)
})
