// Bible question bank. The questions themselves live in js/questions/*.js.
// Format there: [question, [correctAnswer, wrong1, wrong2, wrong3], category]
// The correct answer is always listed first; options are shuffled when a game starts.
import OLD from './questions/old-testament.js'
import NEW from './questions/new-testament.js'

// One combined bank, so a question's index stays the same whichever set the host picks.
// The 4th field is the testament, shown on the question banner.
export const QUESTIONS = [
  ...OLD.map(([q, o, c]) => [q, o, c, 'Old Testament']),
  ...NEW.map(([q, o, c]) => [q, o, c, 'New Testament']),
]

const range = (from, n) => Array.from({ length: n }, (_, i) => from + i)

// The question sets the host can choose from in the lobby.
export const SCOPES = {
  all: { name: 'Whole Bible', blurb: 'Old and New Testament, mixed', pool: range(0, QUESTIONS.length) },
  ot: { name: 'Old Testament', blurb: `${OLD.length} questions`, pool: range(0, OLD.length) },
  nt: { name: 'New Testament', blurb: `${NEW.length} questions`, pool: range(OLD.length, NEW.length) },
}
