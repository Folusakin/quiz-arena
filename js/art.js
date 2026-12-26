// Family-friendly Bible-story illustrations and patterns (original SVGs in assets/art), and where each one is used.

// Absolute URLs: a relative url() inside a CSS custom property resolves against the stylesheet, not the page.
export const img = name => new URL(`assets/art/${name}.svg`, document.baseURI).href

// Each question category gets its own artwork for the question banner.
// `pos` is the CSS object-position that keeps the interesting part in view in a short strip.
export const CATEGORY_ART = {
  Stories: { src: 'ark', pos: '50% 62%' },
  People: { src: 'crown', pos: '50% 50%' },
  Places: { src: 'star', pos: '50% 40%' },
  Miracles: { src: 'loaves', pos: '50% 55%' },
  Parables: { src: 'sheep', pos: '40% 58%' },
  Verses: { src: 'dove', pos: '60% 50%' },
  Books: { src: 'scroll', pos: '50% 50%' },
}
const FALLBACK_ART = { src: 'star', pos: '50% 40%' }
export const categoryArt = cat => CATEGORY_ART[cat] || FALLBACK_ART

// Each game mode has a poster image (mode picker, countdown screen).
export const MODE_ART = {
  duel: { src: 'duel', pos: '50% 50%' },
  royale: { src: 'whale', pos: '40% 50%' },
  groups: { src: 'ark', pos: '50% 45%' },
  tournament: { src: 'crown', pos: '50% 45%' },
}

// Player avatars: a cheerful pattern picked from the player's id, so it never changes.
const AVATAR_TEXTURES = ['pat-stars', 'pat-waves', 'pat-dots', 'pat-zigzag', 'pat-checks', 'pat-scales', 'pat-sun']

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

// A four-pointed sparkle.
export const sparkle = (cls = '') =>
  `<svg class="sparkle ${cls}" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 0C53 37 63 47 100 50C63 53 53 63 50 100C47 63 37 53 0 50C37 47 47 37 50 0Z"/></svg>`

// Warm the cache so screens don't pop in image by image mid-game.
export function preloadArt() {
  const names = new Set([
    'ark', 'dove', 'star', 'sheep', 'whale', 'camel', 'crown', 'oops', 'duel', 'pat-rainbow',
    ...Object.values(CATEGORY_ART).map(a => a.src), ...Object.values(MODE_ART).map(a => a.src), ...AVATAR_TEXTURES,
  ])
  for (const n of names) { const i = new Image(); i.decoding = 'async'; i.src = img(n) }
}
