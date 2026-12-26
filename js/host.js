// The host's browser runs the game: it starts questions, decides when time is up, scores
// answers and advances rounds. Everyone else just reads the shared state and writes answers.
// If the host disconnects, another player can take over (the answer keys live under
// secrets/<room>, which only the current host can read).

import { QUESTIONS, SCOPES } from './questions.js'
import * as L from './logic.js'

export const COUNTDOWN_MS = 3_500
export const REVEAL_MS = 4_000
const GRACE_MS = 600 // allow late-arriving answers a moment after the timer hits zero

export class HostEngine {
  constructor(db, code) {
    this.db = db
    this.code = code
    this.room = null
    this.keys = null
    this.busy = false
    this.lastAction = null
    this.timer = setInterval(() => this.tick(), 200)
  }

  stop() { clearInterval(this.timer) }
  setRoom(room) { this.room = room; this.tick() }
  path(p) { return `rooms/${this.code}/${p}` }

  async run(actionKey, fn) {
    if (this.busy || this.lastAction === actionKey) return
    this.busy = true
    this.lastAction = actionKey
    try { await fn() } catch (e) { console.error('[host]', e) } finally { this.busy = false }
  }

  rosterIds(g) { return Object.keys(g.roster || {}) }
  aliveIds(g) { return this.rosterIds(g).filter(id => !(g.eliminated || {})[id]) }

  async getKeys() {
    if (!this.keys) this.keys = (await this.db.get(`secrets/${this.code}/keys`)) || {}
    return this.keys
  }

  // ── Host actions (called from the UI) ─────────────────────

  async startGame(mode, settings) {
    const players = this.room?.players || {}
    const roster = {}
    for (const [id, p] of Object.entries(players)) if (p.online !== false) roster[id] = p.name
    const n = Object.keys(roster).length
    if (n < 2) throw new Error(mode === 'groups' ? 'You need at least 2 teams online to start.' : 'You need at least 2 players online to start.')
    if (mode === 'groups' && n > L.MAX_GROUPS) throw new Error(`Groups is for up to ${L.MAX_GROUPS} teams, one phone per team. ${n} phones are in the room.`)
    if (mode === 'groups') settings = { ...settings, timeMs: L.GROUPS_MS, elimination: false }
    const standings = {}
    for (const id of Object.keys(roster)) standings[id] = L.emptyStanding()
    const game = {
      gameId: this.db.now(), // lets each phone save this game's trophies exactly once
      status: 'starting',
      mode,
      settings,
      roster,
      round: 0,
      totalRounds: mode === 'tournament' ? settings.rounds : 1,
      standings,
      // Questions this room has already seen, carried over from earlier games so nothing repeats.
      usedQ: this.room?.game?.usedQ || [],
    }
    this.lastAction = null
    await this.db.set(this.path('game'), game)
    await this.startRound(1, game)
  }

  nextRound() {
    const g = this.room?.game
    if (g?.status !== 'roundEnd') return
    this.run(`round:${g.round + 1}`, () => this.startRound(g.round + 1, g))
  }

  async backToLobby() {
    this.lastAction = null
    this.keys = null
    await this.db.update({
      // Keep the list of used questions so the next game in this room gets fresh ones.
      [this.path('game')]: { status: 'lobby', usedQ: this.room?.game?.usedQ || [] },
      [`secrets/${this.code}`]: null,
    })
  }

  // ── Internal steps ────────────────────────────────────────

  async startRound(round, g) {
    const ids = this.rosterIds(g)
    const count = g.settings.count
    const pool = (SCOPES[g.settings.scope] || SCOPES.all).pool
    const picks = L.drawQuestionIndices(pool, count, g.usedQ || [])
    const usedQ = L.nextUsed(pool, g.usedQ || [], picks)
    const questions = []
    const keys = {}
    picks.forEach((qi, i) => {
      const { question, key } = L.prepareQuestion(QUESTIONS[qi])
      questions.push(question)
      keys['q' + i] = key
    })
    let pairings = null
    if (!L.isBoardMode(g.mode)) {
      const pastOpponents = {}
      const byes = {}
      for (const [id, s] of Object.entries(g.standings || {})) {
        pastOpponents[id] = s.opp || []
        byes[id] = s.byes || 0
      }
      // RTDB drops nulls, so a bye is stored as a pairing with no "b".
      pairings = L.makePairings(ids, { pastOpponents, byes }).map(({ a, b }) => (b ? { a, b } : { a }))
    }
    const stats = {}
    for (const id of ids) stats[id] = { correct: 0, ms: 0 }
    this.keys = keys
    const p = k => this.path('game/' + k)
    await this.db.update({
      [`secrets/${this.code}/keys`]: keys,
      [p('status')]: 'countdown',
      [p('round')]: round,
      [p('questions')]: questions,
      [p('qIndex')]: 0,
      [p('startsAt')]: this.db.now() + COUNTDOWN_MS,
      [p('pairings')]: pairings,
      [p('stats')]: stats,
      [p('answers')]: null,
      [p('eliminated')]: null,
      [p('reveal')]: null,
      [p('usedQ')]: usedQ,
    })
  }

  async startQuestion(i) {
    const now = this.db.now()
    const p = k => this.path('game/' + k)
    await this.db.update({
      [p('status')]: 'question',
      [p('qIndex')]: i,
      [p('startedAt')]: now,
      [p('endsAt')]: now + L.limitFor(this.room?.game),
      [p('reveal')]: null,
    })
  }

  async reveal(g) {
    const keys = await this.getKeys()
    const key = keys['q' + g.qIndex]
    const answers = (g.answers || {})['q' + g.qIndex] || {}
    const alive = this.aliveIds(g)
    const stats = { ...(g.stats || {}) }
    const results = {}
    const logResults = {}
    for (const id of alive) {
      const s = L.scoreAnswer(answers[id], key, L.limitFor(g))
      logResults[id] = { ok: s.correct, ...(answers[id] ? { ms: s.ms, c: answers[id].c } : {}) }
      const prev = stats[id] || { correct: 0, ms: 0 }
      stats[id] = { correct: prev.correct + (s.correct ? 1 : 0), ms: prev.ms + s.ms }
      results[id] = s.correct
    }
    const eliminated = { ...(g.eliminated || {}) }
    if (g.mode === 'royale' && g.settings.elimination) {
      for (const id of L.eliminationsFor(alive, results)) eliminated[id] = g.qIndex + 1
    }
    const p = k => this.path('game/' + k)
    await this.db.update({
      [p('status')]: 'reveal',
      [p('reveal')]: { q: g.qIndex, key, results },
      [p(`log/r${g.round}q${g.qIndex}`)]: { key, results: logResults },
      [p('stats')]: stats,
      [p('eliminated')]: eliminated,
      [p('revealUntil')]: this.db.now() + REVEAL_MS,
    })
  }

  async afterReveal(g) {
    const last = g.qIndex + 1 >= (g.questions || []).length
    const oneLeft = g.mode === 'royale' && g.settings.elimination && this.aliveIds(g).length <= 1
    if (last || oneLeft) return this.endRound(g)
    return this.startQuestion(g.qIndex + 1)
  }

  async endRound(g) {
    const p = k => this.path('game/' + k)
    if (L.isBoardMode(g.mode)) {
      await this.db.update({ [p('status')]: 'finished' })
      return
    }
    const pairings = (g.pairings || []).map(x => ({ a: x.a, b: x.b || null }))
    const { standings, results } = L.applyRound(g.standings || {}, pairings, g.stats || {})
    const done = g.round >= g.totalRounds
    await this.db.update({
      [p('standings')]: standings,
      [p(`history/r${g.round}`)]: results.map(r => JSON.parse(JSON.stringify(r))),
      [p('status')]: done ? 'finished' : 'roundEnd',
    })
  }

  tick() {
    const g = this.room?.game
    if (!g || this.busy) return
    const now = this.db.now()
    const players = this.room.players || {}
    switch (g.status) {
      case 'countdown':
        if (now >= g.startsAt) this.run(`q:${g.round}:0`, () => this.startQuestion(0))
        break
      case 'question': {
        const answers = (g.answers || {})['q' + g.qIndex] || {}
        const waitingOn = this.aliveIds(g).filter(id => players[id]?.online !== false)
        const allIn = waitingOn.every(id => answers[id])
        if (allIn || now >= g.endsAt + GRACE_MS) this.run(`reveal:${g.round}:${g.qIndex}`, () => this.reveal(g))
        break
      }
      case 'reveal':
        if (now >= g.revealUntil) this.run(`after:${g.round}:${g.qIndex}`, () => this.afterReveal(g))
        break
    }
  }
}
