import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse, compileScript } from '@vue/compiler-sfc'
import * as vue from 'vue'
import { ROLES } from '../app/utils/avalon.js'

const roleIds = Object.keys(ROLES)

test('every role and shared table motif has accessible scalable vector art', () => {
  for (const id of [...roleIds, 'round-table', 'sealed']) {
    const path = resolve('public/roles', `${id}.svg`)
    assert.ok(existsSync(path), `missing artwork for ${id}`)
    const svg = readFileSync(path, 'utf8')
    assert.match(svg, /<title\b[^>]*>[^<]+<\/title>/, `${id} artwork needs an accessible title`)
    assert.match(svg, /<svg[^>]+viewBox=/, `${id} artwork needs a scalable viewBox`)
  }
})

test('each playable role has an accessible face-forward portrait, not only a symbol', () => {
  for (const id of roleIds) {
    const svg = readFileSync(resolve('public/roles', `${id}.svg`), 'utf8')
    assert.match(svg, new RegExp(`data-role="${id}"`), `${id} portrait must identify its role`)
    assert.match(svg, /class="portrait-face"/, `${id} artwork needs a visible face`)
    assert.match(svg, /class="portrait-eye"/, `${id} artwork needs facial features`)
  }
})

// What RoleArt does with them is run further down.
test('the roles still waiting for pictures have placeholders that say so', () => {
  for (const id of ['lancelot-good', 'lancelot-evil', 'minion']) {
    assert.match(readFileSync(resolve('public/roles', `${id}.svg`), 'utf8'), /data-placeholder="true"/, `${id} placeholder must say so`)
  }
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
  const code = prelude + content.replace(/from ['"]vue['"]/g, `from ${JSON.stringify(import.meta.resolve('vue'))}`)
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

test('RoleArt shows a dropped-in PNG for the new roles and falls back to the placeholder SVG', async () => {
  const RoleArt = await loadRoleArt()
  for (const id of ['lancelot-good', 'lancelot-evil', 'minion']) {
    const { img } = render(RoleArt, { roleId: id, alt: id })
    assert.equal(img().props.src, `/base/roles/${id}.png`)
    // No PNG there: the browser fires error on the image.
    img().props.onError(new Event('error'))
    await vue.nextTick()
    assert.equal(img().props.src, `/base/roles/${id}.svg`, `${id} must fall back to its placeholder`)
  }
})

test('RoleArt goes straight to the SVG for the roles that have their pictures', async () => {
  const RoleArt = await loadRoleArt()
  for (const id of ['merlin', 'assassin', 'loyal', 'sealed']) {
    const { img } = render(RoleArt, { roleId: id, alt: id })
    assert.equal(img().props.src, `/base/roles/${id}.svg`)
    img().props.onError(new Event('error'))
    await vue.nextTick()
    assert.equal(img().props.src, `/base/roles/${id}.svg`)
  }
})
