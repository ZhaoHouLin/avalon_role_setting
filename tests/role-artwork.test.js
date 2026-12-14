import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ROLE_SETS } from '../app/utils/avalon.js'

test('every role and shared table motif has accessible scalable vector art', () => {
  const roleIds = [...new Set(Object.values(ROLE_SETS).flat().map(role => role.id)), 'round-table', 'sealed']
  for (const id of roleIds) {
    const path = resolve('public/roles', `${id}.svg`)
    assert.ok(existsSync(path), `missing artwork for ${id}`)
    const svg = readFileSync(path, 'utf8')
    assert.match(svg, /<title\b[^>]*>[^<]+<\/title>/, `${id} artwork needs an accessible title`)
    assert.match(svg, /<svg[^>]+viewBox=/, `${id} artwork needs a scalable viewBox`)
  }
})
