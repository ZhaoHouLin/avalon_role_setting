import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse, compileScript } from '@vue/compiler-sfc'
import * as vue from 'vue'
import { ladySeen } from '../app/utils/game-guide.js'

// The holder's own game: the room sends the side only to the phone that looked (worker gameView).
const holderGame = { lady: { holder: 3, used: [1, 2], checks: [
  { quest: 2, holder: 1, target: 2, side: undefined },
  { quest: 3, holder: 2, target: 3 },
  { quest: 4, holder: 3, target: 5, side: 'evil' }
] } }
const mine = { lady: { holder: 5, used: [1, 3], checks: [
  { quest: 2, holder: 1, target: 3, side: 'good' },
  { quest: 3, holder: 3, target: 5 }
] } }

test('the holder sees the side of every seat they looked at, and nothing else', () => {
  assert.deepEqual(ladySeen(mine, 1), { 3: 'good' })
  assert.deepEqual(ladySeen(holderGame, 3), { 5: 'evil' })
  // Another phone in the same room is sent no side, so it marks nobody.
  assert.deepEqual(ladySeen(mine, 2), {})
  assert.deepEqual(ladySeen(holderGame, 1), {})
  assert.deepEqual(ladySeen({ lady: null }, 1), {})
  assert.deepEqual(ladySeen(null, 1), {})
})

// Compiles the real PlayTable.vue and mounts it with Vue's own renderer on plain objects.
async function loadTable() {
  const { descriptor } = parse(readFileSync(resolve('app/components/PlayTable.vue'), 'utf8'), { filename: 'PlayTable.vue' })
  const { content } = compileScript(descriptor, { id: 'play-table', inlineTemplate: true })
  const prelude = 'const { ref, computed, watch } = globalThis.__vue;\n'
  const code = prelude + content
    .replace(/from ['"]vue['"]/g, `from ${JSON.stringify(import.meta.resolve('vue'))}`)
    .replace(/from ['"]~\/utils\/([\w-]+\.js)['"]/g, (_, file) => `from ${JSON.stringify(import.meta.resolve(`../app/utils/${file}`))}`)
  globalThis.__vue = vue
  return (await import(`data:text/javascript,${encodeURIComponent(code)}`)).default
}

function mount(component, props) {
  const node = (tag) => ({ tag, props: {}, children: [], parent: null })
  const { createApp } = vue.createRenderer({
    createElement: node, createText: (text) => ({ ...node('#text'), text }), createComment: (text) => ({ ...node('#comment'), text }),
    insert(child, parent, anchor) { child.parent = parent; const at = anchor ? parent.children.indexOf(anchor) : -1; at < 0 ? parent.children.push(child) : parent.children.splice(at, 0, child) },
    remove(child) { const list = child.parent?.children; if (list) list.splice(list.indexOf(child), 1) },
    patchProp(el, key, prev, next) { el.props[key] = next },
    setText(el, text) { el.text = text }, setElementText(el, text) { el.children = [{ ...node('#text'), text }] },
    parentNode: (el) => el.parent, nextSibling: (el) => { const list = el.parent?.children ?? []; return list[list.indexOf(el) + 1] ?? null }
  })
  const root = node('root')
  const app = createApp(component, props)
  app.config.warnHandler = () => {}
  app.mount(root)
  return root
}
const all = (tree, pick) => [tree, ...tree.children.flatMap((child) => all(child, () => true).filter(Boolean))].filter((n) => pick(n))
const classOf = (n) => String(n.props?.class ?? '')
const textOf = (n) => (n.text ?? '') + n.children.map(textOf).join('')
const seats = (root) => all(root, (n) => /\bseat-card\b/.test(classOf(n)))

const players = [1, 2, 3, 4, 5].map((seat) => ({ id: `p-${seat}`, name: `玩家${seat}`, isHost: seat === 1 }))

test('on the holder\'s table the looked-at seat carries its side; no other seat does', async () => {
  const PlayTable = await loadTable()
  const root = mount(PlayTable, { players, me: 1, shape: 'round', seen: ladySeen(mine, 1) })
  const marked = seats(root).map((seat) => all(seat, (n) => /\bseat-seen\b/.test(classOf(n))))
  assert.deepEqual(marked.map((list) => list.length), [0, 0, 1, 0, 0])
  assert.match(classOf(marked[2][0]), /\bgood\b/)
  assert.equal(textOf(marked[2][0]).trim(), '正義')
  // The mark is not the amber guess: no note class on it.
  assert.doesNotMatch(classOf(marked[2][0]), /seat-note/)
})

test('on any other phone no seat carries a side', async () => {
  const PlayTable = await loadTable()
  const root = mount(PlayTable, { players, me: 2, shape: 'round', seen: ladySeen(mine, 2) })
  assert.equal(all(root, (n) => /\bseat-seen\b/.test(classOf(n))).length, 0)
  assert.ok(!/正義|邪惡/.test(textOf(root)))
})
