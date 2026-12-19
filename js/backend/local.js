// Local test backend: the whole "database" lives in localStorage and syncs between tabs of the
// same browser. Each tab is a separate player (the id is kept in sessionStorage).
// Good for trying the game on one computer; not for playing across devices.

const KEY = 'quiz-arena-local-db'

function readTree() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} }
}

function parts(path) { return path.split('/').filter(Boolean) }

function getAt(tree, path) {
  let node = tree
  for (const p of parts(path)) {
    if (node == null || typeof node !== 'object') return null
    node = node[p]
  }
  return node ?? null
}

function setAt(tree, path, value) {
  const ps = parts(path)
  let node = tree
  for (let i = 0; i < ps.length - 1; i++) {
    if (node[ps[i]] == null || typeof node[ps[i]] !== 'object') node[ps[i]] = {}
    node = node[ps[i]]
  }
  const last = ps[ps.length - 1]
  if (value === null || value === undefined) delete node[last]
  else node[last] = JSON.parse(JSON.stringify(value))
}

export async function createLocalBackend() {
  let uid = sessionStorage.getItem('quiz-arena-uid')
  if (!uid) {
    uid = 'p' + Math.random().toString(36).slice(2, 10)
    sessionStorage.setItem('quiz-arena-uid', uid)
  }
  const listeners = new Set()
  const disconnectWrites = new Map()

  const notify = () => {
    const tree = readTree()
    for (const l of listeners) l.cb(getAt(tree, l.path))
  }
  // Fires when another tab changes localStorage.
  window.addEventListener('storage', e => { if (e.key === KEY) notify() })

  const mutate = fn => {
    const tree = readTree()
    fn(tree)
    localStorage.setItem(KEY, JSON.stringify(tree))
    queueMicrotask(notify)
  }

  window.addEventListener('pagehide', () => {
    if (disconnectWrites.size) mutate(t => { for (const [p, v] of disconnectWrites) setAt(t, p, v) })
  })

  return {
    mode: 'local',
    uid,
    now: () => Date.now(),
    async get(path) { return getAt(readTree(), path) },
    async set(path, value) { mutate(t => setAt(t, path, value)) },
    // Multi-path update: keys are full paths from the root.
    async update(updates) { mutate(t => { for (const [p, v] of Object.entries(updates)) setAt(t, p, v) }) },
    async remove(path) { mutate(t => setAt(t, path, null)) },
    subscribe(path, cb) {
      const l = { path, cb }
      listeners.add(l)
      queueMicrotask(() => cb(getAt(readTree(), path)))
      return () => listeners.delete(l)
    },
    onDisconnectSet(path, value) { disconnectWrites.set(path, value) },
  }
}
