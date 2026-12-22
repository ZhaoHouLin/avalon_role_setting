// The look of the table, the parchment and the wax, one file each in public/materials/.
// To use a painted picture instead, put it in that folder and change its name here; nothing
// else names these files (the stylesheet reads them as --m-<name> variables).
export const MATERIALS = Object.freeze({
  wood: 'wood.svg', // the table top, tiled
  parchment: 'parchment.svg', // paper grain, tiled over the parchment colour
  frame: 'frame.svg', // double gold rule with corner flourishes, nine-slice (border-image 30)
  shield: 'shield.svg', // a seat
  shieldTeam: 'shield-team.svg', // a seat on this round's team: gold face
  shieldMe: 'shield-me.svg', // this phone's own seat: heavier rim
  crest: 'crest.svg', // carved in the middle of the table
  waxButton: 'wax-button.svg', // the main button
  waxButtonPlain: 'wax-button-plain.svg', // the main button when it cannot be pressed yet
  waxSeal: 'wax-seal.svg', // the seal on the role letter, broken while it is held
  sealPlain: 'seal-plain.svg', // a quest not yet played
  sealGood: 'seal-blue.svg', // a quest that succeeded
  sealEvil: 'seal-red.svg' // a quest that failed
})

const variable = (name) => `--m-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`

export function materialStyle(baseURL = '/') {
  const base = baseURL.endsWith('/') ? baseURL : `${baseURL}/`
  return Object.fromEntries(Object.entries(MATERIALS).map(([name, file]) => [variable(name), `url("${base}materials/${file}")`]))
}
