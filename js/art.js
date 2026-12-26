// Animal photographs (Wikimedia Commons, freely licensed; see CREDITS.md) and where each one is used.
// Every photo gets the same warm grade and sits in the same frames (arches, circles, full-bleed banners),
// so they read as one set.

// Absolute URLs: a relative url() inside a CSS custom property resolves against the stylesheet, not the page.
export const img = name => new URL(`assets/photos/${name}.webp`, document.baseURI).href

// Focal points (CSS object-position) that keep each animal in view however the photo is cropped.
export const FOCUS = {
  lion: '50% 30%', 'lion-rock': '45% 30%', lambs: '50% 55%', goat: '42% 40%', dove: '45% 45%', camel: '48% 40%',
  whale: '35% 60%', zebras: '55% 55%', 'zebra-pair': '50% 35%', donkey: '72% 35%', eagle: '62% 40%', 'eagle-portrait': '50% 30%',
}
export const focus = name => FOCUS[name] || '50% 50%'

// Each question category gets its own photo for the question banner.
export const CATEGORY_ART = {
  Stories: { src: 'zebras', pos: '55% 45%' }, // two by two, like the ark
  People: { src: 'lion-rock', pos: '45% 28%' }, // Daniel and the lions
  Places: { src: 'camel', pos: '48% 35%' },
  Miracles: { src: 'whale', pos: '35% 62%' }, // Jonah's great fish
  Parables: { src: 'lambs', pos: '50% 45%' }, // the lost sheep
  Verses: { src: 'dove', pos: '45% 40%' },
  Books: { src: 'eagle', pos: '62% 38%' }, // "wings as eagles"
}
const FALLBACK_ART = { src: 'lion', pos: '50% 30%' }
export const categoryArt = cat => CATEGORY_ART[cat] || FALLBACK_ART

// Each game mode has a poster photo (mode picker, countdown screen).
export const MODE_ART = {
  duel: { src: 'lion', pos: '50% 28%' },
  royale: { src: 'whale', pos: '35% 60%' },
  groups: { src: 'zebras', pos: '55% 50%' },
  tournament: { src: 'eagle-portrait', pos: '50% 30%' },
}

// Player avatars: an animal picked from the player's id, so it never changes.
const AVATARS = ['lion', 'sheep', 'goat', 'camel', 'eagle', 'donkey', 'zebra', 'dove', 'cub']

function hash(s) {
  let h = 2166136261
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

export function avatar(id, name, size = '') {
  const animal = AVATARS[hash(id) % AVATARS.length]
  const initial = (String(name || '?').trim()[0] || '?').toUpperCase()
  return `<span class="avatar ${size}" style="background-image:url(${img('av-' + animal)})" aria-hidden="true"><b>${initial.replace(/[<>&"']/g, '')}</b></span>`
}

// A four-pointed sparkle, used as a small gold accent.
export const sparkle = (cls = '') =>
  `<svg class="sparkle ${cls}" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 0C53 37 63 47 100 50C63 53 53 63 50 100C47 63 37 53 0 50C37 47 47 37 50 0Z"/></svg>`

// Warm the cache so screens don't pop in image by image mid-game.
export function preloadArt() {
  const names = new Set([
    ...Object.keys(FOCUS),
    ...Object.values(CATEGORY_ART).map(a => a.src), ...Object.values(MODE_ART).map(a => a.src), ...AVATARS.map(a => 'av-' + a),
  ])
  for (const n of names) { const i = new Image(); i.decoding = 'async'; i.src = img(n) }
}
