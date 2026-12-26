// Pure game rules: no DOM, no network. Unit-tested in tests/logic.test.mjs.

export const QUESTION_MS = 30_000
export const GROUPS_MS = 10_000
export const MAX_GROUPS = 3

/** Question time limit for a game: 10 seconds in Groups, 30 otherwise. */
export const limitFor = g => g?.settings?.timeMs || QUESTION_MS

/** Modes where everyone answers the same questions on one leaderboard (no pairings). */
export const isBoardMode = mode => mode === 'royale' || mode === 'groups'

export function shuffle(arr, rng = Math.random) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Pick `n` question indices, avoiding `used` ones. `pool` is either the bank size (any index
 * from 0 to pool-1) or an array of the indices allowed, e.g. only the Old Testament ones.
 * When the pool runs low, it starts again from the whole pool.
 */
export function drawQuestionIndices(pool, n, used = [], rng = Math.random) {
  const allowed = typeof pool === 'number' ? Array.from({ length: pool }, (_, i) => i) : pool
  const usedSet = new Set(used)
  const fresh = shuffle(allowed.filter(i => !usedSet.has(i)), rng)
  if (fresh.length >= n) return fresh.slice(0, n)
  const rest = shuffle(allowed.filter(i => usedSet.has(i)), rng)
  return [...fresh, ...rest].slice(0, n)
}

/**
 * The used list after drawing `picks`. Once every question in the pool has been asked,
 * that pool starts a fresh cycle: only the questions just drawn count as used.
 */
export function nextUsed(pool, used, picks) {
  const usedSet = new Set(used)
  const allowed = typeof pool === 'number' ? Array.from({ length: pool }, (_, i) => i) : pool
  if (!picks.some(i => usedSet.has(i))) return [...used, ...picks]
  const inPool = new Set(allowed)
  return [...used.filter(i => !inPool.has(i)), ...picks]
}

/** How many questions in the pool haven't been asked yet. */
export function freshCount(pool, used = []) {
  const usedSet = new Set(used)
  const allowed = typeof pool === 'number' ? Array.from({ length: pool }, (_, i) => i) : pool
  return allowed.filter(i => !usedSet.has(i)).length
}

/** Turn a bank entry into a public question (shuffled options) and the index of the right answer. */
export function prepareQuestion([text, options, cat, testament, level], rng = Math.random) {
  const order = shuffle(options.map((_, i) => i), rng)
  const question = { text, cat, options: order.map(i => options[i]) }
  // Firebase rejects undefined values, so only set these when present.
  if (testament) question.t = testament
  if (level) question.d = level
  return {
    question,
    key: order.indexOf(0),
  }
}

/**
 * Random 1v1 pairings. With an odd number of players, one gets a bye (preferring whoever has
 * had the fewest byes). Tries many shuffles to avoid rematches when it can.
 * Returns [{ a, b }] where b is null for a bye.
 */
export function makePairings(ids, { pastOpponents = {}, byes = {} } = {}, rng = Math.random) {
  let pool = [...ids]
  let bye = null
  if (pool.length % 2 === 1) {
    const min = Math.min(...pool.map(id => byes[id] || 0))
    const candidates = pool.filter(id => (byes[id] || 0) === min)
    bye = candidates[Math.floor(rng() * candidates.length)]
    pool = pool.filter(id => id !== bye)
  }
  let best = []
  let bestCost = Infinity
  for (let attempt = 0; attempt < 400 && bestCost > 0; attempt++) {
    const s = shuffle(pool, rng)
    const pairs = []
    let cost = 0
    for (let i = 0; i < s.length; i += 2) {
      pairs.push({ a: s[i], b: s[i + 1] })
      cost += (pastOpponents[s[i]] || []).filter(x => x === s[i + 1]).length
    }
    if (cost < bestCost) {
      best = pairs
      bestCost = cost
    }
  }
  if (bye) best.push({ a: bye, b: null })
  return best
}

/** Score one answer. Unanswered questions count as the full time limit. */
export function scoreAnswer(answer, key, limitMs = QUESTION_MS) {
  if (!answer || typeof answer.c !== 'number') return { correct: false, ms: limitMs }
  const ms = Math.max(0, Math.min(limitMs, Math.round(answer.ms ?? limitMs)))
  return { correct: answer.c === key, ms }
}

/** More correct answers wins; if tied, lower total time wins. */
export function compareStats(x, y) {
  if ((y.correct || 0) !== (x.correct || 0)) return (y.correct || 0) - (x.correct || 0)
  return (x.ms || 0) - (y.ms || 0)
}

/** 'a' | 'b' | 'draw' */
export function matchWinner(statA, statB) {
  const c = compareStats(statA, statB)
  return c < 0 ? 'a' : c > 0 ? 'b' : 'draw'
}

export function emptyStanding() {
  return { wins: 0, draws: 0, losses: 0, points: 0, ms: 0, byes: 0, opp: [] }
}

/**
 * Apply one round's results to the cumulative standings.
 * A bye counts as a win; the player still earns points and time from the questions they answered.
 * Returns { standings, results } (new objects).
 */
export function applyRound(standings, pairings, stats) {
  const next = {}
  for (const [id, s] of Object.entries(standings)) next[id] = { ...emptyStanding(), ...s, opp: [...(s.opp || [])] }
  const results = []
  const add = (id, st) => {
    next[id] ||= emptyStanding()
    next[id].points += st.correct || 0
    next[id].ms += st.ms || 0
  }
  for (const { a, b } of pairings) {
    const sa = stats[a] || { correct: 0, ms: 0 }
    add(a, sa)
    if (!b) {
      next[a].wins++
      next[a].byes++
      results.push({ a, b: null, winner: 'bye', sa })
      continue
    }
    const sb = stats[b] || { correct: 0, ms: 0 }
    add(b, sb)
    next[a].opp.push(b)
    next[b].opp.push(a)
    const w = matchWinner(sa, sb)
    if (w === 'a') { next[a].wins++; next[b].losses++ }
    else if (w === 'b') { next[b].wins++; next[a].losses++ }
    else { next[a].draws++; next[b].draws++ }
    results.push({ a, b, winner: w, sa, sb })
  }
  return { standings: next, results }
}

/** Group ranking: wins (a draw is half a win), then points, then total time. */
export function rankStandings(standings) {
  return Object.entries(standings)
    .map(([id, s]) => ({ id, ...emptyStanding(), ...s }))
    .sort((x, y) =>
      (y.wins + y.draws / 2) - (x.wins + x.draws / 2) ||
      y.points - x.points ||
      x.ms - y.ms)
}

/**
 * Battle royale elimination: everyone who got the question wrong is out,
 * unless that would knock out every remaining player (then nobody is out).
 * `results` maps id -> true/false (correct).
 */
export function eliminationsFor(aliveIds, results) {
  const wrong = aliveIds.filter(id => !results[id])
  return wrong.length === aliveIds.length ? [] : wrong
}

/**
 * Battle royale ranking. With eliminations, survivors rank first, then later eliminations;
 * ties within those groups are broken by correct answers, then time.
 * `eliminated` maps id -> question number they went out on.
 */
export function rankRoyale(ids, stats, eliminated = {}) {
  return ids
    .map(id => ({ id, correct: 0, ms: 0, ...(stats[id] || {}), outAt: eliminated[id] ?? null }))
    .sort((x, y) => {
      const ox = x.outAt ?? Infinity
      const oy = y.outAt ?? Infinity
      if (ox !== oy) return oy - ox
      return compareStats(x, y)
    })
}

// ── Fun stats & trophies ─────────────────────────────────────
// The host records every revealed question in game.log as
//   { key, results: { [id]: { ok: boolean, ms: number|null, c: number|null } } }
// (ms/c are null when the player didn't answer). Everything below is derived from that log.

// A "clutch" answer is a correct one in the last sixth of the time (last 5s of 30, last ~2s of 10).
export const clutchMs = limitMs => limitMs * 5 / 6

/** Log entries in play order. Keys look like "r1q0"; sort by round, then question. */
export function orderedLog(log = {}) {
  return Object.entries(log)
    .map(([k, v]) => { const m = k.match(/^r(\d+)q(\d+)$/); return { r: +m[1], q: +m[2], ...v } })
    .sort((a, b) => a.r - b.r || a.q - b.q)
}

/** Current run of correct answers for each player, plus their best run. */
export function streaks(log = {}) {
  const cur = {}
  const best = {}
  for (const entry of orderedLog(log)) {
    for (const [id, r] of Object.entries(entry.results || {})) {
      cur[id] = r.ok ? (cur[id] || 0) + 1 : 0
      best[id] = Math.max(best[id] || 0, cur[id])
    }
  }
  return { current: cur, best }
}

/** Fastest correct answer on one log entry: { id, ms } or null. */
export function fastestCorrect(entry) {
  let top = null
  for (const [id, r] of Object.entries(entry?.results || {})) {
    if (r.ok && r.ms != null && (!top || r.ms < top.ms)) top = { id, ms: r.ms }
  }
  return top
}

export function playerStats(log = {}, limitMs = QUESTION_MS) {
  const s = {}
  const get = id => (s[id] ||= { faced: 0, answered: 0, correct: 0, correctMs: 0, answeredMs: 0, timeouts: 0, clutch: 0, solo: 0, bestStreak: 0 })
  for (const entry of orderedLog(log)) {
    const rs = Object.entries(entry.results || {})
    const nCorrect = rs.filter(([, r]) => r.ok).length
    for (const [id, r] of rs) {
      const p = get(id)
      p.faced++
      if (r.ms == null) p.timeouts++
      else { p.answered++; p.answeredMs += r.ms }
      if (r.ok) {
        p.correct++
        p.correctMs += r.ms
        if (r.ms >= clutchMs(limitMs)) p.clutch++
        if (nCorrect === 1 && rs.length >= 3) p.solo++
      }
    }
  }
  const { best } = streaks(log)
  for (const [id, p] of Object.entries(s)) p.bestStreak = best[id] || 0
  return s
}

/**
 * Trophies for the end screen. `ranking` is the final ranking (array of ids, best first).
 * Each award: { id: awardId, icon, title, player, stat }.
 * Ties go to whoever ranked higher overall.
 */
export function computeAwards(log, ranking, limitMs = QUESTION_MS) {
  const stats = playerStats(log, limitMs)
  const rankOf = id => { const i = ranking.indexOf(id); return i < 0 ? 1e9 : i }
  const ids = ranking.filter(id => stats[id])
  const sec = ms => (ms / 1000).toFixed(1) + 's'
  const awards = []
  if (ranking[0]) awards.push({ id: 'champion', icon: '\ud83c\udfc6', title: 'Champion', player: ranking[0], stat: 'Top of the leaderboard' })

  // Pick the best player by `score` (higher is better) among those passing `ok`.
  const pick = (ok, score) => {
    const c = ids.filter(id => ok(stats[id]))
    if (!c.length) return null
    return c.sort((a, b) => score(stats[b]) - score(stats[a]) || rankOf(a) - rankOf(b))[0]
  }
  const add = (id, icon, title, player, stat) => { if (player) awards.push({ id, icon, title, player, stat: stat(stats[player]) }) }

  const accuracy = p => p.correct / Math.max(1, p.faced)
  const flawless = pick(p => p.faced >= 3 && p.correct === p.faced, p => p.correct)
  if (flawless) add('flawless', '\ud83d\udc8e', 'Flawless', flawless, p => `${p.correct}/${p.faced} correct`)
  else add('sharpshooter', '\ud83c\udfaf', 'Sharpshooter', pick(p => p.faced >= 3 && accuracy(p) >= 0.6, accuracy), p => `${Math.round(accuracy(p) * 100)}% correct`)
  add('speed', '\u26a1', 'Speed Demon', pick(p => p.correct >= 2, p => -p.correctMs / p.correct), p => `${sec(p.correctMs / p.correct)} average when right`)
  add('streak', '\ud83d\udd25', 'On Fire', pick(p => p.bestStreak >= 3, p => p.bestStreak), p => `${p.bestStreak} in a row`)
  add('solo', '\ud83e\udd89', 'Lone Genius', pick(p => p.solo >= 1, p => p.solo), p => `Only one right ${p.solo === 1 ? 'once' : p.solo + ' times'}`)
  add('clutch', '\u23f1\ufe0f', 'Clutch', pick(p => p.clutch >= 1, p => p.clutch), p => `${p.clutch} right in the last 5 seconds`)
  if (ids.length >= 3) {
    add('snail', '\ud83d\udc22', 'Slow & Steady', pick(p => p.answered >= 2, p => p.answeredMs / p.answered), p => `${sec(p.answeredMs / p.answered)} average answer`)
    add('sleepy', '\ud83d\ude34', 'Sleepyhead', pick(p => p.timeouts >= 2, p => p.timeouts), p => `${p.timeouts} questions timed out`)
    const last = ranking[ranking.length - 1]
    if (last && last !== ranking[0]) awards.push({ id: 'spoon', icon: '\ud83e\udd44', title: 'Wooden Spoon', player: last, stat: 'There\u2019s always next game' })
  }
  return awards
}
