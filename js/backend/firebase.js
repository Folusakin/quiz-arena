// Firebase Realtime Database backend: keeps every player's device in sync.
// Players sign in anonymously (no account needed); the security rules in database.rules.json
// use that anonymous id so each player can only write their own answers.

const V = '10.12.2'
const base = `https://www.gstatic.com/firebasejs/${V}`

export async function createFirebaseBackend(config) {
  const [{ initializeApp }, db, auth] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-database.js`),
    import(`${base}/firebase-auth.js`),
  ])
  const app = initializeApp(config)
  const database = db.getDatabase(app)
  const a = auth.getAuth(app)
  const cred = await auth.signInAnonymously(a)
  const uid = cred.user.uid

  // Server clock offset, so every device measures answer times against the same clock.
  let offset = 0
  db.onValue(db.ref(database, '.info/serverTimeOffset'), s => { offset = s.val() || 0 })

  const r = path => db.ref(database, path)

  return {
    mode: 'firebase',
    uid,
    now: () => Date.now() + offset,
    async get(path) { return (await db.get(r(path))).val() },
    async set(path, value) { await db.set(r(path), value ?? null) },
    async update(updates) { await db.update(db.ref(database), updates) },
    async remove(path) { await db.remove(r(path)) },
    subscribe(path, cb) { return db.onValue(r(path), s => cb(s.val())) },
    onDisconnectSet(path, value) { db.onDisconnect(r(path)).set(value) },
  }
}
