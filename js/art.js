// Artwork and textures from the mood board, and where each one is used.

// Absolute URLs: a relative url() inside a CSS custom property resolves against the stylesheet, not the page.
export const img = name => new URL(`assets/img/${name}.webp`, document.baseURI).href

// Each question category gets its own artwork for the question banner.
// `pos` is the CSS object-position that keeps the interesting part in view in a short strip.
export const CATEGORY_ART = {
  Stories: { src: 'swirl', pos: '50% 40%' },
  People: { src: 'star-girl', pos: '50% 18%' },
  Places: { src: 'croc-gold', pos: '50% 50%' },
  Miracles: { src: 'animal-waves', pos: '50% 45%' },
  Parables: { src: 'cowries', pos: '50% 42%' },
  Verses: { src: 'pink-eye', pos: '50% 38%' },
  Books: { src: 'combs', pos: '50% 35%' },
}
const FALLBACK_ART = { src: 'tex-velvet-green', pos: '50% 50%' }
export const categoryArt = cat => CATEGORY_ART[cat] || FALLBACK_ART

// Each game mode has a poster image (mode picker, countdown screen).
export const MODE_ART = {
  duel: { src: 'pop-faces', pos: '50% 30%' },
  royale: { src: 'dj', pos: '50% 50%' },
  groups: { src: 'salon', pos: '50% 40%' },
  tournament: { src: 'crowned-girl', pos: '60% 20%' },
}

// Player avatars: an animal-print or fabric swatch picked from the player's id, so it never changes.
const AVATAR_TEXTURES = ['tex-leopard', 'tex-zebra', 'croc-gold', 'swirl', 'tex-velvet-green', 'tex-amber-tile', 'tex-plum-leather', 'animal-waves']

function hash(s) {
  let h = 2166136261
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

export function avatar(id, name, size = '') {
  const tex = AVATAR_TEXTURES[hash(id) % AVATAR_TEXTURES.length]
  const initial = (String(name || '?').trim()[0] || '?').toUpperCase()
  return `<span class="avatar ${size}" style="background-image:url(${img(tex)})" aria-hidden="true"><b>${initial.replace(/[<>&"']/g, '')}</b></span>`
}

// The four-pointed sparkle from the mood board.
export const sparkle = (cls = '') =>
  `<svg class="sparkle ${cls}" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 0C53 37 63 47 100 50C63 53 53 63 50 100C47 63 37 53 0 50C37 47 47 37 50 0Z"/></svg>`

// Warm the cache so screens don't pop in image by image mid-game.
export function preloadArt() {
  const names = new Set([
    'salon', 'combs', 'leopard-stars', 'pink-eye', 'cowries', 'crowned-girl', 'crying-face', 'animal-waves', 'pop-faces',
    ...Object.values(CATEGORY_ART).map(a => a.src), ...Object.values(MODE_ART).map(a => a.src), ...AVATAR_TEXTURES,
  ])
  for (const n of names) { const i = new Image(); i.decoding = 'async'; i.src = img(n) }
}
