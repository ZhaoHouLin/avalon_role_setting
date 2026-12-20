import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

test('the roles still waiting for pictures have marked placeholders and take a PNG dropped in later', () => {
  const art = readFileSync(resolve('app/components/RoleArt.vue'), 'utf8')
  for (const id of ['lancelot-good', 'lancelot-evil', 'minion']) {
    assert.match(readFileSync(resolve('public/roles', `${id}.svg`), 'utf8'), /data-placeholder="true"/, `${id} placeholder must say so`)
    assert.ok(art.includes(`'${id}'`), `${id} must try public/roles/${id}.png first`)
  }
  assert.match(art, /@error="fallBack"/, 'a missing PNG must fall back to the placeholder')
})

test('application shell is constrained to the viewport without page scrolling', () => {
  const css = readFileSync(resolve('app/assets/css/main.css'), 'utf8')
  assert.match(css, /\.site-shell\s*\{[^}]*height:\s*100dvh/s, 'site shell must fit the dynamic viewport')
  assert.match(css, /\.site-shell\s*\{[^}]*overflow:\s*hidden/s, 'site shell must not scroll vertically')
  assert.match(css, /#main-content\s*\{[^}]*min-height:\s*0/s, 'main content must be allowed to shrink')
})
