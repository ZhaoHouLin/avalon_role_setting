import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { MATERIALS, materialStyle } from '../app/utils/materials.js'

const css = readFileSync(resolve('app/assets/css/main.css'), 'utf8')

test('every material is one file in public/materials, named only in the materials list', () => {
  assert.ok(Object.keys(MATERIALS).length >= 8, 'wood, parchment, frame, shield, wax and seals at least')
  for (const [name, file] of Object.entries(MATERIALS)) {
    assert.match(file, /^[a-z0-9-]+\.(svg|webp|png|jpg|avif)$/, `${name} must be a plain file name`)
    assert.ok(existsSync(resolve('public/materials', file)), `missing public/materials/${file} for ${name}`)
  }
})

test('the page gets each material as a CSS variable under the site base', () => {
  const style = materialStyle('/avalon_role_setting/')
  for (const [name, file] of Object.entries(MATERIALS)) {
    const key = `--m-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
    assert.equal(style[key], `url("/avalon_role_setting/materials/${file}")`, key)
  }
})

test('the stylesheet uses every material through its variable and never names a material file', () => {
  for (const name of Object.keys(MATERIALS)) {
    const key = `--m-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
    assert.ok(css.includes(`var(${key})`), `main.css never uses ${key}`)
  }
  for (const file of readdirSync(resolve('public/materials'))) {
    assert.ok(!css.includes(file), `main.css names ${file}; go through the variable instead`)
  }
})

test('fonts are served from this site, never from Google', () => {
  const fonts = readFileSync(resolve('app/assets/css/fonts.css'), 'utf8')
  assert.doesNotMatch(css + fonts, /fonts\.(googleapis|gstatic)\.com/)
  const faces = [...(css + fonts).matchAll(/@font-face\s*\{[^}]*\}/g)].map((m) => m[0])
  assert.ok(faces.length >= 2, 'the title face and the text face')
  // The text face is the whole font in slices: every slice says which characters it holds.
  const slices = faces.filter((face) => face.includes("'Noto Serif TC'"))
  assert.ok(slices.length > 100, `Noto Serif TC in slices, found ${slices.length}`)
  for (const face of slices) assert.match(face, /unicode-range:\s*U\+/)
  const covers = (face, char) => /unicode-range:\s*([^;]+)/.exec(face)[1].split(',').some((part) => {
    const [a, b = a] = part.trim().replace(/^U\+/i, '').split('-').map((hex) => parseInt(hex, 16))
    return char.codePointAt(0) >= a && char.codePointAt(0) <= b
  })
  for (const char of '安哲熊君玲豪') assert.ok(slices.some((face) => covers(face, char)), `${char}, common in names, is in a slice`)
  for (const face of faces) {
    const url = /url\(['"]?([^'")]+)['"]?\)/.exec(face)?.[1]
    assert.ok(url && !/^https?:/.test(url), `font must be a local file: ${url}`)
    assert.ok(existsSync(resolve('app/assets/css', url)), `missing font file ${url}`)
  }
})
