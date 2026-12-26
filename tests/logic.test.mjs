import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as L from '../js/logic.js'
import { QUESTIONS } from '../js/questions.js'

// Small seeded RNG so tests are repeatable.
function rng(seed = 42) {
  return () => ((seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32)
}

test('question bank is well-formed and has no duplicate questions or options', () => {
  assert.ok(QUESTIONS.length >= 150, `only ${QUESTIONS.length} questions`)
  const seen = new Set()
  for (const [text, options, cat] of QUESTIONS) {
    assert.equal(typeof text, 'string')
    assert.equal(options.length, 4, text)
    assert.equal(new Set(options).size, 4, `duplicate option in: ${text}`)
    assert.ok(cat, text)
    assert.ok(!seen.has(text), `duplicate question: ${text}`)
    seen.add(text)
  }
})

test('prepareQuestion shuffles options and tracks the correct one', () => {
  const r = rng(7)
  for (let i = 0; i < 50; i++) {
    const entry = QUESTIONS[i]
    const { question, key } = L.prepareQuestion(entry, r)
    assert.equal(question.options[key], entry[1][0])
    assert.deepEqual([...question.options].sort(), [...entry[1]].sort())
  }
})

test('drawQuestionIndices avoids used questions until the bank runs out', () => {
  const picks = L.drawQuestionIndices(20, 5, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], rng())
  assert.equal(picks.length, 5)
  assert.ok(picks.every(i => i >= 10))
  const more = L.drawQuestionIndices(10, 5, [0, 1, 2, 3, 4, 5, 6, 7], rng())
  assert.equal(new Set(more).size, 5)
  assert.ok(more.includes(8) && more.includes(9))
})

test('drawQuestionIndices can draw from a pool of allowed indices', () => {
  const pool = [10, 11, 12, 13, 14, 15]
  const picks = L.drawQuestionIndices(pool, 4, [10, 11], rng())
  assert.ok(picks.every(i => [12, 13, 14, 15].includes(i)))
  const wrap = L.drawQuestionIndices(pool, 5, [10, 11, 12, 13, 99], rng())
  assert.equal(new Set(wrap).size, 5)
  assert.ok(wrap.every(i => pool.includes(i)))
})

test('prepareQuestion keeps the testament label when there is one', () => {
  const { question } = L.prepareQuestion(['Q?', ['a', 'b', 'c', 'd'], 'People', 'New Testament'], rng())
  assert.equal(question.t, 'New Testament')
  assert.ok(!('t' in L.prepareQuestion(['Q?', ['a', 'b', 'c', 'd'], 'People'], rng()).question))
})

test('nextUsed remembers questions across games and restarts a pool once it is used up', () => {
  assert.deepEqual(L.nextUsed([1, 2, 3, 4], [1], [2, 3]), [1, 2, 3])
  // 4 is the only fresh one, so 1 is reused: the pool starts a new cycle, other pools are kept.
  assert.deepEqual(L.nextUsed([1, 2, 3, 4], [9, 1, 2, 3], [4, 1]), [9, 4, 1])
  assert.equal(L.freshCount([1, 2, 3, 4], [9, 1, 2]), 2)
})

test('Groups games use a 10-second limit and a board ranking', () => {
  assert.equal(L.limitFor({ settings: { timeMs: L.GROUPS_MS } }), 10_000)
  assert.equal(L.limitFor({ settings: {} }), 30_000)
  assert.ok(L.isBoardMode('groups') && L.isBoardMode('royale') && !L.isBoardMode('duel'))
  assert.equal(L.scoreAnswer({ c: 1, ms: 4000 }, 1, 10_000).correct, true)
})

test('makePairings pairs everyone once and gives one bye when odd', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const p = L.makePairings(ids, {}, rng())
  const all = p.flatMap(x => [x.a, x.b]).filter(Boolean)
  assert.deepEqual([...all].sort(), ids)
  assert.equal(p.filter(x => !x.b).length, 1)
})

test('makePairings avoids rematches and repeat byes when possible', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const pastOpponents = { a: ['b'], b: ['a'], c: ['d'], d: ['c'], e: [] }
  const byes = { e: 1 }
  for (let s = 1; s < 30; s++) {
    const p = L.makePairings(ids, { pastOpponents, byes }, rng(s))
    for (const { a, b } of p) {
      if (!b) { assert.notEqual(a, 'e'); continue }
      assert.ok(!(pastOpponents[a] || []).includes(b), `rematch ${a}-${b}`)
    }
  }
})

test('scoreAnswer: correct, wrong, unanswered, clamped', () => {
  assert.deepEqual(L.scoreAnswer({ c: 2, ms: 4000 }, 2), { correct: true, ms: 4000 })
  assert.deepEqual(L.scoreAnswer({ c: 1, ms: 4000 }, 2), { correct: false, ms: 4000 })
  assert.deepEqual(L.scoreAnswer(undefined, 2), { correct: false, ms: 30000 })
  assert.deepEqual(L.scoreAnswer({ c: 2, ms: 99999 }, 2), { correct: true, ms: 30000 })
})

test('matchWinner: most correct wins, then faster time, else draw', () => {
  assert.equal(L.matchWinner({ correct: 5, ms: 90000 }, { correct: 4, ms: 10000 }), 'a')
  assert.equal(L.matchWinner({ correct: 4, ms: 20000 }, { correct: 4, ms: 15000 }), 'b')
  assert.equal(L.matchWinner({ correct: 4, ms: 15000 }, { correct: 4, ms: 15000 }), 'draw')
})

test('applyRound updates wins, points, time, opponents and byes', () => {
  const standings = { a: L.emptyStanding(), b: L.emptyStanding(), c: L.emptyStanding() }
  const stats = { a: { correct: 3, ms: 30000 }, b: { correct: 3, ms: 25000 }, c: { correct: 1, ms: 50000 } }
  const { standings: s, results } = L.applyRound(standings, [{ a: 'a', b: 'b' }, { a: 'c', b: null }], stats)
  assert.equal(results[0].winner, 'b')
  assert.equal(s.b.wins, 1)
  assert.equal(s.a.losses, 1)
  assert.equal(s.c.wins, 1)
  assert.equal(s.c.byes, 1)
  assert.equal(s.a.points, 3)
  assert.deepEqual(s.a.opp, ['b'])
  assert.deepEqual(standings.a.opp, [], 'input not mutated')
})

test('rankStandings: wins, then points, then time', () => {
  const ranked = L.rankStandings({
    a: { wins: 3, draws: 0, points: 10, ms: 100 },
    b: { wins: 3, draws: 0, points: 12, ms: 900 },
    c: { wins: 3, draws: 0, points: 12, ms: 500 },
    d: { wins: 2, draws: 2, points: 20, ms: 1 },
  })
  assert.deepEqual(ranked.map(r => r.id), ['d', 'c', 'b', 'a'])
})

test('eliminations: wrong answers out unless everyone is wrong', () => {
  assert.deepEqual(L.eliminationsFor(['a', 'b', 'c'], { a: true, b: false, c: false }), ['b', 'c'])
  assert.deepEqual(L.eliminationsFor(['a', 'b'], { a: false, b: false }), [])
})

test('rankRoyale: survivors first, later eliminations above earlier', () => {
  const ranked = L.rankRoyale(
    ['a', 'b', 'c', 'd'],
    { a: { correct: 2, ms: 10 }, b: { correct: 5, ms: 10 }, c: { correct: 4, ms: 10 }, d: { correct: 4, ms: 5 } },
    { a: 3, b: 6 },
  )
  assert.deepEqual(ranked.map(r => r.id), ['d', 'c', 'b', 'a'])
})

test('streaks and fastestCorrect read the log in play order', () => {
  const log = {
    r1q1: { key: 0, results: { a: { ok: true, ms: 3000 }, b: { ok: true, ms: 2000 } } },
    r1q0: { key: 0, results: { a: { ok: true, ms: 1000 }, b: { ok: false, ms: 500 } } },
    r2q0: { key: 0, results: { a: { ok: true, ms: 1000 }, b: { ok: true, ms: 9000 } } },
  }
  const s = L.streaks(log)
  assert.deepEqual(s.current, { a: 3, b: 2 })
  assert.deepEqual(s.best, { a: 3, b: 2 })
  assert.deepEqual(L.fastestCorrect(log.r1q1), { id: 'b', ms: 2000 })
  assert.equal(L.fastestCorrect({ results: { a: { ok: false, ms: 1 } } }), null)
})

test('computeAwards hands out trophies from the log', () => {
  const R = (ok, ms) => ({ ok, ms, c: ms == null ? null : 0 })
  const log = {}
  // a: perfect and quick; b: slow, one clutch; c: times out a lot, one lone-genius answer
  for (let q = 0; q < 4; q++) log[`r1q${q}`] = { key: 0, results: { a: R(true, 2000), b: R(true, 26000), c: R(false, null) } }
  log.r1q4 = { key: 0, results: { a: R(false, 4000), b: R(false, 5000), c: R(true, 9000) } }
  const awards = L.computeAwards(log, ['a', 'b', 'c'])
  const by = Object.fromEntries(awards.map(x => [x.id, x.player]))
  assert.equal(by.champion, 'a')
  assert.equal(by.sharpshooter, 'a') // 4/5, not flawless
  assert.equal(by.speed, 'a')
  assert.equal(by.streak, 'a')
  assert.equal(by.clutch, 'b')
  assert.equal(by.solo, 'c')
  assert.equal(by.sleepy, 'c')
  assert.equal(by.snail, 'b')
  assert.equal(by.spoon, 'c')
})

test('computeAwards: flawless replaces sharpshooter; small games skip the joke awards', () => {
  const log = {}
  for (let q = 0; q < 3; q++) log[`r1q${q}`] = { key: 0, results: { a: { ok: true, ms: 1000 }, b: { ok: false, ms: 2000 } } }
  const ids = L.computeAwards(log, ['a', 'b']).map(x => x.id)
  assert.ok(ids.includes('flawless') && !ids.includes('sharpshooter'))
  assert.ok(!ids.includes('spoon') && !ids.includes('snail'))
})

test('the Bible bank has every difficulty in both testaments and pools filter correctly', async () => {
  const { QUESTIONS, poolFor } = await import('../js/questions.js')
  for (const scope of ['all', 'ot', 'nt']) for (const level of ['mixed', 'easy', 'medium', 'hard']) {
    const pool = poolFor(scope, level)
    assert.ok(pool.length >= 60, `${scope}/${level} has ${pool.length}`)
    for (const i of pool) {
      const [, opts, , t, d] = QUESTIONS[i]
      assert.equal(new Set(opts).size, 4)
      if (level !== 'mixed') assert.equal(d, level)
      if (scope === 'ot') assert.equal(t, 'Old Testament')
      if (scope === 'nt') assert.equal(t, 'New Testament')
    }
  }
  assert.equal(poolFor('all', 'mixed').length, QUESTIONS.length)
})
