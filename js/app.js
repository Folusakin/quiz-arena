import { firebaseConfig } from './config.js'
import { HostEngine } from './host.js'
import * as L from './logic.js'
import { img, focus, categoryArt, MODE_ART, avatar, sparkle, preloadArt } from './art.js'
import { sfx, unlock as unlockAudio, isMuted, toggleMute } from './sfx.js'
import * as confetti from './confetti.js'
import { SCOPES, LEVELS, poolFor } from './questions.js'

const $app = document.getElementById('app')
const MODES = {
  duel: { name: '1v1 Duel', blurb: 'Random pairs, one match. Most correct answers wins; ties go to the faster player.' },
  royale: { name: 'Battle Royale', blurb: 'Everyone plays the same questions at once with a live leaderboard.' },
  groups: { name: 'Groups', blurb: 'Up to 3 teams, one phone per team. Huddle up and agree on each answer in 10 seconds!' },
  tournament: { name: 'Tournament', blurb: '5 rounds of 1v1 with new opponents each round. Ranked by wins, then points, then speed.' },
}
const LETTERS = ['A', 'B', 'C', 'D']

const state = {
  db: null,
  code: null,
  room: null,
  engine: null,
  unsub: null,
  error: '',
  settings: { mode: 'duel', count: 10, elimination: false, rounds: 5, scope: 'all', level: 'mixed' },
  lobbyMounted: false,
}

// ── Helpers ──────────────────────────────────────────────────

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const secs = ms => (ms / 1000).toFixed(1) + 's'
// In local test mode every tab is its own player, so the name is kept per tab.
const nameStore = () => (state.db?.mode === 'local' ? sessionStorage : localStorage)
const myName = () => nameStore().getItem('quiz-arena-name') || ''
const uid = () => state.db.uid
const isHost = () => state.room?.hostId === uid()
const nameOf = id => state.room?.game?.roster?.[id] ?? state.room?.players?.[id]?.name ?? 'Someone'

function codeFromUrl() {
  const m = location.hash.match(/^#([A-Za-z]{4})$/)
  return m ? m[1].toUpperCase() : null
}

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  return Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('')
}

function inviteLink() {
  return `${location.origin}${location.pathname}${location.search}#${state.code}`
}

function setError(msg) {
  state.error = msg
  render()
}

// ── Boot & room lifecycle ────────────────────────────────────

async function boot() {
  const forceLocal = new URLSearchParams(location.search).has('local')
  try {
    if (firebaseConfig.apiKey && !forceLocal) {
      const { createFirebaseBackend } = await import('./backend/firebase.js')
      state.db = await createFirebaseBackend(firebaseConfig)
    } else {
      const { createLocalBackend } = await import('./backend/local.js')
      state.db = await createLocalBackend()
    }
  } catch (e) {
    console.error(e)
    $app.innerHTML = `<div class="card"><h2>Couldn\u2019t connect</h2><p class="muted">${esc(e.message)}</p>
      <p class="muted">Check the Firebase settings in <code>js/config.js</code>, and that Anonymous sign-in is enabled.</p></div>`
    return
  }
  document.getElementById('mode-badge').textContent = state.db.mode === 'local' ? 'Local test mode' : ''
  window.addEventListener('hashchange', () => {
    const code = codeFromUrl()
    if (code !== state.code) code && myName() ? joinRoom(code) : leaveRoom()
  })
  const code = codeFromUrl()
  if (code && myName()) joinRoom(code)
  else render()
  setInterval(tickTimers, 100)
  preloadArt()
}

async function createRoom() {
  if (!readName()) return
  let code = newCode()
  for (let i = 0; i < 5 && (await state.db.get(`rooms/${code}/hostId`)); i++) code = newCode()
  await state.db.update({
    [`rooms/${code}/hostId`]: uid(),
    [`rooms/${code}/createdAt`]: state.db.now(),
  })
  location.hash = code
  await joinRoom(code)
}

async function joinRoom(code) {
  code = code.toUpperCase()
  const host = await state.db.get(`rooms/${code}/hostId`)
  if (!host) {
    history.replaceState(null, '', location.pathname + location.search)
    return setError(`Room ${code} doesn\u2019t exist. Check the code, or create a new room.`)
  }
  if (state.unsub) state.unsub()
  state.code = code
  state.error = ''
  state.lobbyMounted = false
  if (location.hash !== '#' + code) history.replaceState(null, '', '#' + code)
  const me = `rooms/${code}/players/${uid()}`
  const existing = await state.db.get(me)
  await state.db.set(me, { name: myName(), joinedAt: existing?.joinedAt ?? state.db.now(), online: true })
  state.db.onDisconnectSet(`${me}/online`, false)
  state.unsub = state.db.subscribe(`rooms/${code}`, room => {
    state.room = room
    syncEngine()
    render()
    effects()
  })
}

function leaveRoom() {
  if (state.unsub) state.unsub()
  if (state.engine) state.engine.stop()
  if (state.code && state.db) state.db.set(`rooms/${state.code}/players/${uid()}/online`, false)
  Object.assign(state, { unsub: null, engine: null, code: null, room: null, lobbyMounted: false })
  history.replaceState(null, '', location.pathname + location.search)
  render()
}

function syncEngine() {
  if (isHost() && !state.engine) state.engine = new HostEngine(state.db, state.code)
  if (!isHost() && state.engine) { state.engine.stop(); state.engine = null }
  if (state.engine) state.engine.setRoom(state.room)
}

async function takeOverHost() {
  try {
    await state.db.set(`rooms/${state.code}/hostId`, uid())
  } catch (e) {
    setError('Couldn\u2019t take over as host: ' + e.message)
  }
}

function readName() {
  const input = document.getElementById('name')
  const name = (input?.value ?? myName()).trim().slice(0, 20)
  if (!name) { setError('Pick a name first.'); return false }
  nameStore().setItem('quiz-arena-name', name)
  return true
}

async function submitAnswer(choice) {
  const g = state.room?.game
  if (!g || g.status !== 'question') return
  const path = `rooms/${state.code}/game/answers/q${g.qIndex}/${uid()}`
  if (g.answers?.['q' + g.qIndex]?.[uid()]) return
  const ms = Math.max(0, Math.min(L.limitFor(g), state.db.now() - g.startedAt))
  state.pending = { q: `${g.round}:${g.qIndex}`, c: choice }
  sfx.lock()
  render()
  try { await state.db.set(path, { c: choice, ms }) } catch (e) { console.error(e) }
}

// ── Rendering ────────────────────────────────────────────────

function render() {
  if (!state.db) return
  if (!state.code || !state.room) {
    state.lobbyMounted = false
    return renderHome()
  }
  const g = state.room.game
  if (!g || g.status === 'lobby' || g.status === 'starting') return renderLobby()
  state.lobbyMounted = false
  const inGame = !!g.roster?.[uid()]
  const screens = { countdown: renderCountdown, question: renderQuestion, reveal: renderQuestion, roundEnd: renderRoundEnd, finished: renderFinished }
  const html = (screens[g.status] || renderCountdown)(g, inGame)
  $app.innerHTML = gameHeader(g, inGame) + html + hostBar(g)
  tickTimers()
}

function renderHome() {
  const code = codeFromUrl()
  $app.innerHTML = `
    <section class="collage" aria-hidden="true">
      <img class="arch c-left" src="${img('lambs')}" style="object-position:32% 50%" alt="">
      <img class="arch c-mid" src="${img('lion')}" style="object-position:${focus('lion')}" alt="">
      <img class="arch c-right" src="${img('camel')}" style="object-position:47% 50%" alt="">
      ${sparkle('c-spark s1')}${sparkle('c-spark s2')}${sparkle('c-spark s3')}
    </section>
    <div class="card hero paper">
      <h1>Bible Quiz Arena ${sparkle('inline')}</h1>
      <p class="ink-muted">Live Bible trivia for the whole family, from Genesis to Revelation. Team games, 1v1 duels, battle royale and tournaments.</p>
      ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}
      <label class="field">Your name <span class="ink-muted small">(or team name for Groups)</span>
        <input id="name" maxlength="20" autocomplete="nickname" placeholder="e.g. Sam" value="${esc(myName())}">
      </label>
      ${code ? `<button class="btn primary big" data-act="join-url">Join room ${esc(code)}</button>` : `
      <button class="btn primary big" data-act="create">Create a room</button>
      <div class="or">or join one</div>
      <div class="row">
        <input id="code" maxlength="4" placeholder="CODE" class="code-input" autocapitalize="characters">
        <button class="btn" data-act="join">Join</button>
      </div>`}
    </div>`
  $app.insertAdjacentHTML('beforeend', cabinetHtml() + '<p class="center small credits-link"><a href="credits.html">Photo credits</a></p>')
  document.getElementById('name').focus()
}

function playersList() {
  const players = Object.entries(state.room.players || {}).sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0))
  return players.map(([id, p]) => `
    <li class="${p.online === false ? 'offline' : ''}">
      <span class="who">${avatar(id, p.name)}${esc(p.name)}${id === uid() ? ' <span class="muted">(you)</span>' : ''}</span>
      <span>${id === state.room.hostId ? '<span class="tag">host</span>' : ''}${p.online === false ? '<span class="tag dim">offline</span>' : ''}</span>
    </li>`).join('')
}

function hostOffline() {
  const h = state.room.players?.[state.room.hostId]
  return !h || h.online === false
}

function renderLobby() {
  const online = Object.values(state.room.players || {}).filter(p => p.online !== false).length
  if (!state.lobbyMounted) {
    state.lobbyMounted = true
    $app.innerHTML = `
      <div class="ticket-wrap" style="--art:url(${img('lion-rock')})">
        <div class="ticket">
          <div class="ticket-label">Room code</div>
          <div class="room-code">${esc(state.code)}</div>
          <div class="row center-row">
            <button class="btn primary" data-act="copy">Copy invite link</button>
            <button class="btn ghost ink" data-act="leave">Leave</button>
          </div>
        </div>
      </div>
      <div class="card">
        <p class="error" id="lobby-error"></p>
        <h3>Players <span class="muted" id="player-count"></span></h3>
        <ul class="players" id="players"></ul>
      </div>
      <div class="card" id="lobby-controls"></div>`
  }
  document.getElementById('players').innerHTML = playersList()
  document.getElementById('player-count').textContent = `(${online} online)`
  document.getElementById('lobby-error').textContent = state.error
  const controls = document.getElementById('lobby-controls')
  const want = isHost() ? 'host' : hostOffline() ? 'takeover' : 'wait'
  if (controls.dataset.kind !== want || want === 'host') {
    if (controls.dataset.kind !== want) {
      controls.dataset.kind = want
      controls.innerHTML = want === 'host' ? hostSettingsHtml() : want === 'takeover'
        ? `<p>The host has disconnected.</p><button class="btn primary" data-act="takeover">Take over as host</button>`
        : `<figure class="wait-art"><img class="arch" src="${img('donkey')}" style="object-position:${focus('donkey')}" alt="A young donkey waiting patiently">
            <figcaption>Waiting for <b>${esc(nameOf(state.room.hostId))}</b> to start the game\u2026</figcaption></figure>`
    }
    if (want === 'host') {
      const start = document.getElementById('start')
      const groups = state.settings.mode === 'groups'
      const tooMany = groups && online > L.MAX_GROUPS
      start.disabled = online < 2 || tooMany
      start.textContent = online < 2 ? `Waiting for at least 2 ${groups ? 'teams' : 'players'}\u2026`
        : tooMany ? `Groups is for up to ${L.MAX_GROUPS} teams (${online} phones here)` : `Start ${MODES[state.settings.mode].name}`
    }
  }
}

function hostSettingsHtml() {
  const s = state.settings
  const counts = [3, 5, 7, 10, 15, 20]
  return `
    <h3>Game settings</h3>
    <div class="modes">
      ${Object.entries(MODES).map(([k, m]) => `
        <label class="mode ${s.mode === k ? 'on' : ''}">
          <span class="mode-frame"><img class="mode-art arch" src="${img(MODE_ART[k].src)}" style="object-position:${MODE_ART[k].pos}" alt=""></span>
          <span class="mode-text"><input type="radio" name="mode" value="${k}" ${s.mode === k ? 'checked' : ''}>
          <b>${m.name}</b><span class="muted small">${m.blurb}</span></span>
        </label>`).join('')}
    </div>
    <h3>Questions from</h3>
    <div class="scopes">
      ${Object.entries(SCOPES).map(([k, sc]) => `<label class="scope ${s.scope === k ? 'on' : ''}"><input type="radio" name="scope" value="${k}" ${s.scope === k ? 'checked' : ''}>
          <b>${sc.name}</b><span class="muted small">${sc.blurb}</span></label>`).join('')}
    </div>
    <h3>Difficulty</h3>
    <div class="scopes levels">
      ${Object.entries(LEVELS).map(([k, lv]) => `<label class="scope lvl-${k} ${s.level === k ? 'on' : ''}"><input type="radio" name="level" value="${k}" ${s.level === k ? 'checked' : ''}>
          <b>${lv.name}</b><span class="muted small">${lv.blurb}</span></label>`).join('')}
    </div>
    ${(() => {
      const pool = poolFor(s.scope, s.level)
      const fresh = L.freshCount(pool, state.room?.game?.usedQ || [])
      return `<p class="muted small pool-note">${fresh === pool.length ? `${pool.length} questions in this set.` : fresh > 0 ? `${fresh} of ${pool.length} questions not played yet in this room.` : `All ${pool.length} played! Starting a fresh round of them.`}</p>`
    })()}
    <label class="field inline">Questions ${s.mode === 'tournament' ? 'per round' : s.mode === 'duel' ? 'per match' : ''}
      <select id="count">${counts.map(c => `<option ${c === s.count ? 'selected' : ''}>${c}</option>`).join('')}</select>
    </label>
    ${s.mode === 'royale' ? `
      <label class="check"><input type="checkbox" id="elim" ${s.elimination ? 'checked' : ''}>
        Eliminations: a wrong answer knocks you out (unless everyone left gets it wrong)</label>` : ''}
    ${s.mode === 'groups' ? `<p class="muted small">Each team plays on one phone, named after the team. Every question has a 10-second timer.</p>`
      : s.mode === 'tournament' ? `<p class="muted small">${s.rounds} rounds. Every question has a 30-second timer.</p>` : '<p class="muted small">Every question has a 30-second timer.</p>'}
    <button class="btn primary big" id="start" data-act="start">Start</button>`
}

function gameHeader(g, inGame) {
  const q = Math.min((g.qIndex ?? 0) + 1, g.questions?.length || 0)
  const parts = [MODES[g.mode]?.name]
  if (g.mode === 'tournament') parts.push(`Round ${g.round} of ${g.totalRounds}`)
  if (['question', 'reveal'].includes(g.status)) parts.push(`Question ${q} of ${g.questions.length}`)
  return `
    <div class="topbar">
      <span>${parts.map(esc).join(' \u00b7 ')}</span>
      <span class="muted small">Room ${esc(state.code)}</span>
    </div>
    ${inGame ? '' : '<div class="banner">A game is in progress. You\u2019re watching, and you\u2019ll be in the next one.</div>'}`
}

function hostBar(g) {
  if (!isHost()) {
    return hostOffline() ? `<div class="hostbar"><span class="muted">The host disconnected.</span><button class="btn small" data-act="takeover">Take over as host</button></div>` : ''
  }
  const end = `<button class="btn ghost small" data-act="lobby">End game</button>`
  if (g.status === 'roundEnd') return `<div class="hostbar"><button class="btn primary big" data-act="next">Start round ${g.round + 1}</button>${end}</div>`
  if (g.status === 'finished') return `<div class="hostbar"><button class="btn primary big" data-act="lobby">Back to lobby</button></div>`
  return `<div class="hostbar">${end}</div>`
}

function myPairing(g) {
  return (g.pairings || []).find(p => p.a === uid() || p.b === uid())
}

function opponentOf(g, id = uid()) {
  const p = (g.pairings || []).find(x => x.a === id || x.b === id)
  if (!p) return null
  return p.a === id ? p.b || null : p.a
}

function renderCountdown(g, inGame) {
  let sub = ''
  if (g.mode === 'groups') sub = `${Object.keys(g.roster).map(id => esc(nameOf(id))).join(' vs ')} \u00b7 ${g.questions.length} questions, 10 seconds each. Huddle up!`
  else if (g.mode === 'royale') sub = `${Object.keys(g.roster).length} players, ${g.questions.length} questions${g.settings.elimination ? ', with eliminations' : ''}`
  else if (inGame) {
    const opp = opponentOf(g)
    sub = opp ? `You vs <b>${esc(nameOf(opp))}</b>` : 'You have a bye this round (it counts as a win). Play on for points!'
  }
  const title = g.mode === 'tournament' ? `Round ${g.round}` : 'Get ready'
  return `
    <div class="card poster center" style="--art:url(${img(MODE_ART[g.mode].src)});--pos:${MODE_ART[g.mode].pos}">
      <h2 class="display">${title}</h2>
      <p class="big-sub">${sub}</p>
      <div class="countdown" data-countdown="${g.startsAt}"></div>
    </div>`
}

function renderQuestion(g, inGame) {
  const q = g.questions[g.qIndex]
  const art = categoryArt(q.cat)
  const revealing = g.status === 'reveal' && g.reveal?.q === g.qIndex
  const answers = g.answers?.['q' + g.qIndex] || {}
  const mine = answers[uid()] ?? (state.pending?.q === `${g.round}:${g.qIndex}` ? state.pending : null)
  const out = g.eliminated?.[uid()]
  const canAnswer = inGame && !out && !mine && g.status === 'question'

  const options = q.options.map((opt, i) => {
    const cls = ['opt', 'opt-' + i]
    if (mine?.c === i) cls.push('picked')
    if (revealing && g.reveal.key === i) cls.push('correct')
    else if (revealing && mine?.c === i) cls.push('wrong')
    return `<button class="${cls.join(' ')}" data-answer="${i}" ${canAnswer ? '' : 'disabled'}>
      <span class="letter">${LETTERS[i]}</span><span>${esc(opt)}</span></button>`
  }).join('')

  let status = ''
  const cry = `<img class="status-face" src="${img('av-goat')}" alt="">`
  if (revealing && inGame && g.reveal.results?.[uid()] !== undefined) {
    const ok = g.reveal.results[uid()]
    const justOut = out === g.qIndex + 1
    const seed = `${g.gameId}${g.round}${g.qIndex}${uid()}`
    const streak = L.streaks(g.log).current[uid()] || 0
    status = ok
      ? `<div class="status good">${sparkle('pop s1')}${sparkle('pop s2')}${sparkle('pop s3')}${streak >= 3 ? `\ud83d\udd25 ${streak} in a row!` : pickLine(HYPE_RIGHT, seed)} <span class="time">${secs(answers[uid()]?.ms ?? 0)}</span></div>`
      : `<div class="status bad">${cry}<span>${mine ? pickLine(HYPE_WRONG, seed) : 'Time\u2019s up!'}${justOut ? ' You\u2019re out!' : ''}</span></div>`
  } else if (out) {
    status = `<div class="status bad">${cry}<span>You were knocked out on question ${out}. Watch the rest!</span></div>`
  } else if (mine && !revealing) {
    status = `<div class="status">Locked in. Waiting for the others\u2026</div>`
  }

  return `
    <div class="card qcard">
      <div class="q-banner">
        <img src="${img(art.src)}" style="object-position:${art.pos}" alt="">
        <span class="q-tags"><span class="tag cat">${q.t ? `<span class="testament">${esc(q.t)}</span> \u00b7 ` : ''}${esc(q.cat)}</span>${q.d ? `<span class="tag level lvl-${esc(q.d)}">${esc(LEVELS[q.d]?.name || q.d)}</span>` : ''}</span>
        ${g.status === 'question' ? `<span class="timer-text" data-timer-text="${g.endsAt}"></span>` : ''}
      </div>
      ${g.status === 'question' ? `<div class="timer"><div class="timer-fill" data-timer="${g.endsAt}" data-limit="${L.limitFor(g)}"></div></div>` : '<div class="timer"></div>'}
      <h2 class="question">${esc(q.text)}</h2>
      <div class="options">${options}</div>
      ${status}
      ${revealing ? fastestLine(g) : ''}
    </div>
    ${L.isBoardMode(g.mode) ? royaleBoard(g, answers) : duelPanel(g, answers, inGame)}`
}

function fastestLine(g) {
  const f = L.fastestCorrect(g.log?.[`r${g.round}q${g.qIndex}`])
  if (!f) return `<div class="fastest">\ud83d\ude31 Nobody got this one!</div>`
  return `<div class="fastest">\u26a1 Fastest: ${avatar(f.id, nameOf(f.id), 'sm')}<b>${esc(f.id === uid() ? 'You' : nameOf(f.id))}</b> <span>${secs(f.ms)}</span></div>`
}

const flame = (g, id) => { const n = L.streaks(g.log).current[id] || 0; return n >= 2 ? `<span class="flame" title="${n} in a row">\ud83d\udd25${n}</span>` : '' }

function duelPanel(g, answers, inGame) {
  const revealing = g.status === 'reveal'
  const line = (id, label) => {
    if (!id) return ''
    const st = g.stats?.[id] || { correct: 0, ms: 0 }
    const done = !!answers[id]
    return `<div class="duel-side">
      ${avatar(id, nameOf(id), 'lg')}
      <div class="duel-name">${esc(label)}</div>
      <div class="duel-score">${st.correct}${flame(g, id)}</div>
      <div class="muted small">${revealing ? secs(st.ms) : done ? 'answered \u2713' : 'thinking\u2026'}</div>
    </div>`
  }
  if (inGame) {
    const opp = opponentOf(g)
    return `<div class="card duel">${line(uid(), 'You')}<div class="vs">vs</div>${opp ? line(opp, nameOf(opp)) : '<div class="duel-side muted">Bye</div>'}</div>`
  }
  // Spectators see every match.
  return `<div class="card"><h3>Matches</h3>${(g.pairings || []).map(p => `
    <div class="match-row"><span>${esc(nameOf(p.a))} <b>${g.stats?.[p.a]?.correct ?? 0}</b></span>
    <span class="muted">vs</span><span>${p.b ? `<b>${g.stats?.[p.b]?.correct ?? 0}</b> ${esc(nameOf(p.b))}` : '<i>bye</i>'}</span></div>`).join('')}</div>`
}

function royaleBoard(g, answers) {
  const ids = Object.keys(g.roster)
  const ranked = L.rankRoyale(ids, g.stats || {}, g.eliminated || {})
  const alive = ids.filter(id => !g.eliminated?.[id])
  const answered = alive.filter(id => answers[id]).length
  return `
    <div class="card">
      <div class="board-head"><h3>Leaderboard</h3>
        <span class="muted small">${[g.settings.elimination ? `${alive.length} of ${ids.length} still in` : '', g.status === 'question' ? `${answered}/${alive.length} answered` : ''].filter(Boolean).join(' \u00b7 ')}</span></div>
      <ol class="board">${ranked.map((r, i) => `
        <li class="${r.id === uid() ? 'me' : ''} ${r.outAt ? 'out' : ''}">
          <span class="rank">${i + 1}</span><span class="who">${avatar(r.id, nameOf(r.id), 'sm')}${esc(nameOf(r.id))}${r.outAt ? ' <span class="tag dim">out</span>' : ''}</span>
          <span class="pts">${flame(g, r.id)}${r.correct}</span><span class="muted small">${secs(r.ms)}</span>
        </li>`).join('')}</ol>
    </div>`
}

function resultLine(r) {
  const nm = id => esc(nameOf(id))
  if (r.winner === 'bye') return `<div class="match-row"><span><b>${nm(r.a)}</b> had a bye</span><span class="muted">${r.sa.correct} correct \u00b7 ${secs(r.sa.ms)}</span></div>`
  const aCls = r.winner === 'a' ? 'win' : r.winner === 'draw' ? '' : 'lose'
  const bCls = r.winner === 'b' ? 'win' : r.winner === 'draw' ? '' : 'lose'
  return `<div class="match-row">
    <span class="${aCls}">${nm(r.a)} <b>${r.sa.correct}</b> <span class="muted small">${secs(r.sa.ms)}</span></span>
    <span class="muted">${r.winner === 'draw' ? 'draw' : 'vs'}</span>
    <span class="${bCls}"><span class="muted small">${secs(r.sb.ms)}</span> <b>${r.sb.correct}</b> ${nm(r.b)}</span></div>`
}

function myResultCard(results) {
  const r = results.find(x => x.a === uid() || x.b === uid())
  if (!r) return ''
  if (r.winner === 'bye') return `<div class="card result" style="--art:url(${img('donkey')});--pos:${focus('donkey')}"><div><h2 class="display">Bye round</h2><p>It counts as a win.</p><p class="big-sub">${r.sa.correct} correct in ${secs(r.sa.ms)}</p></div></div>`
  const meA = r.a === uid()
  const me = meA ? r.sa : r.sb
  const them = meA ? r.sb : r.sa
  const won = r.winner === (meA ? 'a' : 'b')
  const verdict = r.winner === 'draw' ? 'It\u2019s a draw!' : won ? 'You won!' : 'You lost'
  const art = r.winner === 'draw' ? 'zebra-pair' : won ? 'lion' : 'goat'
  const tie = me.correct === them.correct && r.winner !== 'draw' ? '<p class="muted small">Tied on correct answers, so it came down to speed.</p>' : ''
  return `<div class="card result ${won ? 'glow' : ''}" style="--art:url(${img(art)});--pos:${focus(art)}">
    <div><h2 class="display">${verdict}${won ? sparkle('inline') : ''}</h2>
    <p class="big-sub">You <b>${me.correct}</b> \u2013 <b>${them.correct}</b> ${esc(nameOf(meA ? r.b : r.a))}</p>
    <p class="muted">Your time ${secs(me.ms)} \u00b7 their time ${secs(them.ms)}</p>${tie}</div></div>`
}

function standingsTable(g) {
  const ranked = L.rankStandings(g.standings || {})
  return `<table class="table">
    <thead><tr><th>#</th><th>Player</th><th>W\u2013D\u2013L</th><th>Points</th><th>Time</th></tr></thead>
    <tbody>${ranked.map((r, i) => `<tr class="${r.id === uid() ? 'me' : ''}">
      <td>${i + 1}</td><td class="who">${avatar(r.id, nameOf(r.id), 'sm')}${esc(nameOf(r.id))}</td><td>${r.wins}\u2013${r.draws}\u2013${r.losses}</td><td>${r.points}</td><td>${secs(r.ms)}</td></tr>`).join('')}
    </tbody></table>`
}

function renderRoundEnd(g) {
  const results = g.history?.['r' + g.round] || []
  return `${myResultCard(results)}
    <div class="card"><h3>Round ${g.round} results</h3>${results.map(resultLine).join('')}</div>
    <div class="card"><h3>Standings after ${g.round} of ${g.totalRounds}</h3>${standingsTable(g)}</div>
    ${isHost() ? '' : '<p class="waiting center">Waiting for the host to start the next round\u2026</p>'}`
}

function renderFinished(g) {
  if (L.isBoardMode(g.mode)) {
    const ranked = L.rankRoyale(Object.keys(g.roster), g.stats || {}, g.eliminated || {})
    return `${podium(ranked.map(r => r.id))}${trophyCase(g)}${royaleBoard({ ...g, status: 'finished' }, {})}`
  }
  const results = g.history?.['r' + g.round] || []
  const ranked = L.rankStandings(g.standings || {})
  return `${podium(ranked.map(r => r.id))}
    ${trophyCase(g)}
    ${g.mode === 'duel' ? myResultCard(results) + `<div class="card"><h3>All matches</h3>${results.map(resultLine).join('')}</div>` : ''}
    <div class="card"><h3>${g.mode === 'tournament' ? 'Final standings' : 'Ranking'}</h3>${standingsTable(g)}</div>`
}

function podium(ids) {
  const place = ['1st', '2nd', '3rd']
  return `<div class="card champion" style="--art:url(${img('lion-rock')})">
    <img class="crown-art medal" src="${img('av-lion')}" alt="">
    <h2 class="display">${sparkle('inline')} ${esc(nameOf(ids[0]))} wins!</h2>
    <div class="podium">${ids.slice(0, 3).map((id, i) => `<div class="p${i + 1}">${avatar(id, nameOf(id), i === 0 ? 'lg' : '')}<div class="place">${place[i]}</div><div class="pname">${esc(nameOf(id))}</div></div>`).join('')}</div></div>`
}

function tickTimers() {
  if (!state.db) return
  const now = state.db.now()
  for (const el of document.querySelectorAll('[data-timer]')) {
    const left = Math.max(0, +el.dataset.timer - now)
    el.style.width = (left / (+el.dataset.limit || L.QUESTION_MS)) * 100 + '%'
    el.classList.toggle('low', left < (+el.dataset.limit || L.QUESTION_MS) / 3)
  }
  for (const el of document.querySelectorAll('[data-timer-text]')) {
    const left = Math.ceil(Math.max(0, +el.dataset.timerText - now) / 1000)
    el.textContent = left + 's'
    el.classList.toggle('urgent', left <= 5)
    const key = 't' + el.dataset.timerText + ':' + left
    if (left >= 1 && left <= 5 && state.lastBeep !== key) { state.lastBeep = key; sfx.tick() }
  }
  for (const el of document.querySelectorAll('[data-countdown]')) {
    const left = Math.ceil(Math.max(0, +el.dataset.countdown - now) / 1000)
    el.textContent = left > 0 ? left : 'Go!'
    const key = 'c' + el.dataset.countdown + ':' + left
    if (left >= 1 && left <= 3 && state.lastBeep !== key) {
      state.lastBeep = key
      sfx.beep()
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump')
    }
  }
}

// ── Game feel: sounds, confetti, trophies ────────────────────

const HYPE_RIGHT = ['Correct!', 'Big brain!', 'Nailed it!', 'Yesss!', 'Too easy!', 'Genius!', 'Sharp!']
const HYPE_WRONG = ['Oof!', 'Not quite\u2026', 'So close!', 'Nope!', 'Next one!']
const pickLine = (list, seed) => list[[...String(seed)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % list.length]

function rankingIds(g) {
  return L.isBoardMode(g.mode)
    ? L.rankRoyale(Object.keys(g.roster || {}), g.stats || {}, g.eliminated || {}).map(r => r.id)
    : L.rankStandings(g.standings || {}).map(r => r.id)
}

// Runs after every update; does something only when the game reaches a new phase.
function effects() {
  const g = state.room?.game
  if (!g || !g.status || g.status === 'lobby') { state.phaseKey = null; return }
  const key = `${g.gameId}:${g.status}:${g.round}:${g.qIndex}`
  if (key === state.phaseKey) return
  const first = state.phaseKey === undefined // page just loaded: don't replay old moments
  state.phaseKey = key
  const me = uid()
  if (g.status === 'question') { if (!first) sfx.go(); return }
  if (g.status === 'reveal' && g.reveal?.results?.[me] !== undefined && !first) {
    if (g.reveal.results[me]) {
      const streak = L.streaks(g.log).current[me] || 0
      streak >= 3 ? sfx.streak() : sfx.correct()
      requestAnimationFrame(() => confetti.burst(document.querySelector('.status.good'), streak >= 3 ? 70 : 36))
    } else sfx.wrong()
    return
  }
  if (g.status === 'roundEnd' && !first) {
    const r = (g.history?.['r' + g.round] || []).find(x => x.a === me || x.b === me)
    const won = r && (r.winner === 'bye' || r.winner === (r.a === me ? 'a' : 'b'))
    if (won) { sfx.win(); confetti.burst(document.querySelector('.result'), 80) } else if (r) sfx.lose()
    return
  }
  if (g.status === 'finished') {
    const ranking = rankingIds(g)
    const awards = L.computeAwards(g.log || {}, ranking, L.limitFor(g))
    saveToCabinet(g, awards)
    if (first) return
    ranking[0] === me ? sfx.win() : sfx.lose()
    confetti.shower(ranking[0] === me ? 4000 : 2200)
    awards.forEach((a, i) => setTimeout(() => {
      sfx.trophy()
      if (a.player === me) confetti.burst(document.querySelector(`[data-award="${a.id}"]`), 30)
    }, 900 + i * 450))
  }
}

// Each phone keeps the trophies its player has won, shown on the home screen.
function readCabinet() {
  try { return JSON.parse(localStorage.getItem('quiz-arena-cabinet')) || { games: {}, trophies: {}, played: 0 } }
  catch { return { games: {}, trophies: {}, played: 0 } }
}
function saveToCabinet(g, awards) {
  if (!g.gameId || !g.roster?.[uid()]) return
  const cab = readCabinet()
  if (cab.games[g.gameId]) return
  const mine = awards.filter(a => a.player === uid())
  cab.games[g.gameId] = mine.map(a => a.id)
  cab.played = (cab.played || 0) + 1
  for (const a of mine) {
    const t = (cab.trophies[a.id] ||= { icon: a.icon, title: a.title, n: 0 })
    t.n++
  }
  localStorage.setItem('quiz-arena-cabinet', JSON.stringify(cab))
}

function cabinetHtml() {
  const cab = readCabinet()
  const items = Object.values(cab.trophies || {}).sort((a, b) => b.n - a.n)
  if (!cab.played) return ''
  const total = items.reduce((n, t) => n + t.n, 0)
  return `<div class="card cabinet">
    <h3>Your trophy cabinet</h3>
    <p class="muted small">${cab.played} game${cab.played === 1 ? '' : 's'} played \u00b7 ${total} troph${total === 1 ? 'y' : 'ies'} won</p>
    ${items.length ? `<div class="shelf">${items.map(t => `<div class="shelf-item" title="${esc(t.title)}"><span class="shelf-icon">${t.icon}</span><span class="shelf-n">\u00d7${t.n}</span><span class="shelf-name">${esc(t.title)}</span></div>`).join('')}</div>`
      : '<p class="small">No trophies yet. Your first one is out there!</p>'}
  </div>`
}

const TROPHY_SVG = `<svg class="cup" viewBox="0 0 64 64" aria-hidden="true">
  <defs><linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="#f7d77a"/><stop offset=".55" stop-color="#e8b84a"/><stop offset="1" stop-color="#b8862a"/></linearGradient></defs>
  <path d="M19 12H9c0 9 5 14 11 15M45 12h10c0 9-5 14-11 15" fill="none" stroke="#b8862a" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M17 6h30v12c0 10-7 17-15 17S17 28 17 18z" fill="url(#gold)"/>
  <path d="M23 10v8c0 5 3 9 6 11" fill="none" stroke="#fff6d8" stroke-width="2.5" stroke-linecap="round" opacity=".7"/>
  <rect x="29" y="34" width="6" height="9" fill="#c9962f"/><rect x="21" y="43" width="22" height="5" rx="2" fill="url(#gold)"/>
  <rect x="17" y="48" width="30" height="10" rx="2.5" fill="#3a0a1c"/><rect x="24" y="51" width="16" height="4" rx="1" fill="#e8b84a" opacity=".8"/>
</svg>`

function trophyCase(g) {
  const awards = L.computeAwards(g.log || {}, rankingIds(g), L.limitFor(g))
  if (!awards.length) return ''
  const animate = state.animatedGame !== g.gameId
  state.animatedGame = g.gameId
  const mineCount = awards.filter(a => a.player === uid()).length
  return `<div class="card trophies ${animate ? 'animate' : ''}">
    <h3>Trophies</h3>
    ${g.roster?.[uid()] ? `<p class="muted small">${mineCount ? `You won ${mineCount} troph${mineCount === 1 ? 'y' : 'ies'}! They\u2019re saved in your cabinet.` : 'No trophies for you this time. Next game!'}</p>` : ''}
    <div class="trophy-grid">${awards.map((a, i) => `
      <div class="trophy ${a.id === 'champion' ? 'champ' : ''} ${a.player === uid() ? 'mine' : ''}" data-award="${a.id}" style="--i:${i}">
        <div class="trophy-icon">${a.id === 'champion' ? TROPHY_SVG : `<span>${a.icon}</span>`}</div>
        <div class="trophy-title">${esc(a.title)}</div>
        <div class="trophy-who">${avatar(a.player, nameOf(a.player), 'sm')}<span>${esc(nameOf(a.player))}</span></div>
        <div class="trophy-stat">${esc(a.stat)}</div>
      </div>`).join('')}</div>
  </div>`
}

// ── Events ───────────────────────────────────────────────────

document.addEventListener('pointerdown', unlockAudio, { passive: true })
const $mute = document.getElementById('mute')
const paintMute = () => { $mute.textContent = isMuted() ? '\ud83d\udd07' : '\ud83d\udd0a'; $mute.setAttribute('aria-label', isMuted() ? 'Turn sound on' : 'Turn sound off') }
$mute.addEventListener('click', () => { unlockAudio(); toggleMute(); paintMute(); sfx.lock() })
paintMute()

$app.addEventListener('click', async e => {
  const ans = e.target.closest('[data-answer]')
  if (ans && !ans.disabled) return submitAnswer(+ans.dataset.answer)
  const btn = e.target.closest('[data-act]')
  if (!btn) return
  switch (btn.dataset.act) {
    case 'create': return createRoom()
    case 'join': {
      if (!readName()) return
      const code = document.getElementById('code').value.trim()
      if (!/^[A-Za-z]{4}$/.test(code)) return setError('Room codes are 4 letters.')
      return joinRoom(code)
    }
    case 'join-url': return readName() && joinRoom(codeFromUrl())
    case 'leave': return leaveRoom()
    case 'copy': {
      try { await navigator.clipboard.writeText(inviteLink()); btn.textContent = 'Copied!' }
      catch { prompt('Copy this link:', inviteLink()) }
      setTimeout(() => (btn.textContent = 'Copy invite link'), 1500)
      return
    }
    case 'takeover': return takeOverHost()
    case 'start': {
      state.error = ''
      try {
        const s = state.settings
        await state.engine.startGame(s.mode, { count: s.count, elimination: s.mode === 'royale' && s.elimination, rounds: s.rounds, scope: s.scope, level: s.level })
      } catch (err) { setError(err.message) }
      return
    }
    case 'next': return state.engine?.nextRound()
    case 'lobby': {
      if (btn.closest('.hostbar') && state.room?.game?.status !== 'finished' && !confirm('End this game for everyone and go back to the lobby?')) return
      return state.engine?.backToLobby()
    }
  }
})

$app.addEventListener('change', e => {
  const s = state.settings
  if (e.target.name === 'mode') s.mode = e.target.value
  else if (e.target.name === 'scope') s.scope = e.target.value
  else if (e.target.name === 'level') s.level = e.target.value
  else if (e.target.id === 'count') s.count = +e.target.value
  else if (e.target.id === 'elim') s.elimination = e.target.checked
  else return
  const controls = document.getElementById('lobby-controls')
  if (controls) { controls.dataset.kind = ''; render() }
})

$app.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return
  if (e.target.id === 'code') $app.querySelector('[data-act="join"]')?.click()
  if (e.target.id === 'name') $app.querySelector('[data-act="create"],[data-act="join-url"]')?.click()
})

boot()
