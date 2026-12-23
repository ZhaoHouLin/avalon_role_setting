import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse, compileScript } from '@vue/compiler-sfc'
import * as vue from 'vue'
import { ROLES } from '../app/utils/avalon.js'
import { ART_FALLBACK, roleArtFile } from '../app/utils/role-art.js'

const roleIds = Object.keys(ROLES)
// The boss's portraits (20261222), and the minion's (20261223).
const PORTRAITS = ['merlin', 'percival', 'loyal-1', 'loyal-2', 'loyal-3', 'loyal-4', 'lancelot-good', 'assassin', 'morgana', 'mordred', 'oberon', 'lancelot-evil', 'minion']

test('every portrait is a WebP of the same size, small enough for a phone', () => {
  for (const id of PORTRAITS) {
    const path = resolve('public/roles', `${id}.webp`)
    assert.ok(existsSync(path), `missing portrait for ${id}`)
    const bytes = readFileSync(path)
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', `${id} must be a WebP`)
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', `${id} must be a WebP`)
    assert.ok(bytes.length < 120_000, `${id} portrait is ${bytes.length} bytes`)
  }
})

test('every role has a picture: a portrait, or the minion placeholder that says so', () => {
  for (const id of roleIds) {
    const file = roleArtFile(id, 1)
    const shown = existsSync(resolve('public/roles', file)) ? file : ART_FALLBACK[id]
    assert.ok(shown && existsSync(resolve('public/roles', shown)), `${id} shows ${file}, which is missing, and has no placeholder`)
  }
  const svg = readFileSync(resolve('public/roles', ART_FALLBACK.minion), 'utf8')
  assert.match(svg, /data-placeholder="true"/, 'the minion placeholder must say so')
})

test('the minion now shows its own portrait; the placeholder stays only as the fallback', () => {
  assert.equal(roleArtFile('minion'), 'minion.webp')
  assert.ok(existsSync(resolve('public/roles', 'minion.webp')), 'the minion portrait is in place, so the placeholder is not shown')
})

test('the shared motifs are accessible scalable vectors', () => {
  for (const id of ['round-table', 'sealed', 'minion']) {
    const svg = readFileSync(resolve('public/roles', `${id}.svg`), 'utf8')
    assert.match(svg, /<title\b[^>]*>[^<]+<\/title>/, `${id} artwork needs an accessible title`)
    assert.match(svg, /<svg[^>]+viewBox=/, `${id} artwork needs a scalable viewBox`)
  }
})

test('the loyal servants take turns over the four portraits by seat alone', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seat) => roleArtFile('loyal', seat)),
    ['loyal-1.webp', 'loyal-2.webp', 'loyal-3.webp', 'loyal-4.webp', 'loyal-1.webp', 'loyal-2.webp', 'loyal-3.webp', 'loyal-4.webp', 'loyal-1.webp', 'loyal-2.webp'])
  assert.equal(roleArtFile('loyal'), 'loyal-1.webp', 'no seat yet still shows a portrait')
  // The other roles look the same from every seat.
  assert.equal(roleArtFile('merlin', 3), roleArtFile('merlin', 7))
})

test('application shell is constrained to the viewport without page scrolling', () => {
  const css = readFileSync(resolve('app/assets/css/main.css'), 'utf8')
  assert.match(css, /\.site-shell\s*\{[^}]*height:\s*100dvh/s, 'site shell must fit the dynamic viewport')
  assert.match(css, /\.site-shell\s*\{[^}]*overflow:\s*hidden/s, 'site shell must not scroll vertically')
  assert.match(css, /#main-content\s*\{[^}]*min-height:\s*0/s, 'main content must be allowed to shrink')
})

// Compiles the real RoleArt.vue and mounts it with Vue's own renderer on a small tree of plain
// objects, so that the component runs as it does in the page: its src, and what an error does.
async function loadRoleArt() {
  const { descriptor } = parse(readFileSync(resolve('app/components/RoleArt.vue'), 'utf8'), { filename: 'RoleArt.vue' })
  const { content } = compileScript(descriptor, { id: 'role-art', inlineTemplate: true })
  // Nuxt imports these by itself; here they come from Vue and a stand-in for the runtime config.
  const prelude = 'const { ref, computed, watch } = globalThis.__vue; const useRuntimeConfig = () => ({ app: { baseURL: "/base/" } });\n'
  const code = prelude + content
    .replace(/from ['"]vue['"]/g, `from ${JSON.stringify(import.meta.resolve('vue'))}`)
    .replace(/from ['"]~\/utils\/([\w-]+\.js)['"]/g, (_, file) => `from ${JSON.stringify(import.meta.resolve(`../app/utils/${file}`))}`)
  globalThis.__vue = vue
  return (await import(`data:text/javascript,${encodeURIComponent(code)}`)).default
}

function render(component, props) {
  const node = (tag) => ({ tag, props: {}, children: [], parent: null })
  const { createApp } = vue.createRenderer({
    createElement: node, createText: (text) => ({ ...node('#text'), text }), createComment: (text) => ({ ...node('#comment'), text }),
    insert(child, parent, anchor) { child.parent = parent; const at = anchor ? parent.children.indexOf(anchor) : -1; at < 0 ? parent.children.push(child) : parent.children.splice(at, 0, child) },
    remove(child) { const list = child.parent?.children; if (list) list.splice(list.indexOf(child), 1) },
    patchProp(el, key, prev, next) { el.props[key] = next },
    setText(el, text) { el.text = text }, setElementText(el, text) { el.children = [{ ...node('#text'), text }] },
    parentNode: (el) => el.parent, nextSibling: (el) => { const list = el.parent?.children ?? []; return list[list.indexOf(el) + 1] ?? null },
  })
  const root = node('root')
  const app = createApp(component, props)
  app.mount(root)
  return { img: () => root.children.find((child) => child.tag === 'img'), app }
}

test('RoleArt shows the WebP portraits, the loyal servant by seat', async () => {
  const RoleArt = await loadRoleArt()
  for (const [props, src] of [[{ roleId: 'merlin' }, 'merlin.webp'], [{ roleId: 'lancelot-evil' }, 'lancelot-evil.webp'], [{ roleId: 'loyal', seat: 6 }, 'loyal-2.webp'], [{ roleId: 'sealed' }, 'sealed.svg']]) {
    const { img } = render(RoleArt, { ...props, alt: props.roleId })
    assert.equal(img().props.src, `/base/roles/${src}`)
    // A portrait that is there never swaps on an error.
    img().props.onError(new Event('error'))
    await vue.nextTick()
    assert.equal(img().props.src, `/base/roles/${src}`)
  }
})

test('RoleArt tries a dropped-in minion portrait and falls back to the placeholder', async () => {
  const RoleArt = await loadRoleArt()
  const { img } = render(RoleArt, { roleId: 'minion', alt: 'minion' })
  assert.equal(img().props.src, '/base/roles/minion.webp')
  // No minion.webp there: the browser fires error on the image.
  img().props.onError(new Event('error'))
  await vue.nextTick()
  assert.equal(img().props.src, '/base/roles/minion.svg')
})
