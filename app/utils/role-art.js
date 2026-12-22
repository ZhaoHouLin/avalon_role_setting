// Which picture in public/roles/ shows a role. The boss's portraits are WebP; the four loyal
// servants take turns by seat, so a seat alone decides it and the picture tells nobody anything
// about the other seats. The minion has no portrait yet: minion.webp is tried, then the placeholder.
const PORTRAITS = new Set(['merlin', 'percival', 'assassin', 'morgana', 'mordred', 'oberon', 'lancelot-good', 'lancelot-evil', 'minion'])
export const LOYAL_PICTURES = 4
export const ART_FALLBACK = Object.freeze({ minion: 'minion.svg' })

export function roleArtFile(roleId, seat = 0) {
  if (roleId === 'loyal') {
    const n = Number.isInteger(seat) && seat > 0 ? ((seat - 1) % LOYAL_PICTURES) + 1 : 1
    return `loyal-${n}.webp`
  }
  return PORTRAITS.has(roleId) ? `${roleId}.webp` : `${roleId}.svg`
}
