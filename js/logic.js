// Pure game rules: no DOM, no network. Unit-tested in tests/logic.test.mjs.

export const QUESTION_MS = 30_000

export function shuffle(arr, rng = Math.random) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Pick `n` question indices from a bank of `bankSize`, avoiding `used` ones.
 * When the bank runs low, it starts again from the full bank.
 */
export function drawQuestionIndices(bankSize, n, used = [], rng = Math.random) {
  const usedSet = new Set(used)
  let fresh = []
  for (let i = 0; i < bankSize; i++) if (!usedSet.has(i)) fresh.push(i)
  fresh = shuffle(fresh, rng)
  if (fresh.length >= n) return fresh.slice(0, n)
  const rest = shuffle([...usedSet].filter(i => i < bankSize), rng)
  return [...fresh, ...rest].slice(0, n)
}

/** Turn a bank entry into a public question (shuffled options) and the index of the right answer. */
export function prepareQuestion([text, options, cat], rng = Math.random) {
  const order = shuffle(options.map((_, i) => i), rng)
  return {
    question: { text, cat, options: order.map(i => options[i]) },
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
