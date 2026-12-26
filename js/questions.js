// Bible question bank. The questions themselves live in js/questions/*.js.
// Format there: [question, [correctAnswer, wrong1, wrong2, wrong3], category, difficulty]
// The correct answer is always listed first; options are shuffled when a game starts.
import OLD from './questions/old-testament.js'
import NEW from './questions/new-testament.js'

// One combined bank, so a question's index stays the same whichever set the host picks.
// Bank entries are [question, options, category, testament, difficulty]; the testament is shown on the banner.
export const QUESTIONS = [
  ...OLD.map(([q, o, c, d]) => [q, o, c, 'Old Testament', d]),
  ...NEW.map(([q, o, c, d]) => [q, o, c, 'New Testament', d]),
]

// The question sets the host can choose from in the lobby.
export const SCOPES = {
  all: { name: 'Whole Bible', blurb: 'Old and New, mixed', test: () => true },
  ot: { name: 'Old Testament', blurb: 'Genesis to Malachi', test: t => t === 'Old Testament' },
  nt: { name: 'New Testament', blurb: 'Matthew to Revelation', test: t => t === 'New Testament' },
}

export const LEVELS = {
  mixed: { name: 'Mixed', blurb: 'A bit of everything' },
  easy: { name: 'Easy', blurb: 'Great for kids' },
  medium: { name: 'Medium', blurb: 'Sunday-school stars' },
  hard: { name: 'Hard', blurb: 'For Bible buffs' },
}

/** Indices of the bank's questions in a set (scope) at a difficulty level. */
export function poolFor(scope = 'all', level = 'mixed') {
  const s = SCOPES[scope] || SCOPES.all
  const pool = []
  QUESTIONS.forEach(([, , , t, d], i) => { if (s.test(t) && (level === 'mixed' || !LEVELS[level] || d === level)) pool.push(i) })
  return pool
}
