// Sound effects synthesised with the Web Audio API (no audio files to download).
// Phones only allow sound after the player taps something, so unlock() runs on the first tap.

let ctx = null
let muted = localStorage.getItem('quiz-arena-muted') === '1'

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    ctx = new AC()
  }
  if (ctx.state === 'suspended') ctx.resume()
}

export const isMuted = () => muted
export function toggleMute() {
  muted = !muted
  localStorage.setItem('quiz-arena-muted', muted ? '1' : '0')
  return muted
}

function tone(freq, start, dur, { type = 'sine', vol = 0.18, slide = 0 } = {}) {
  const t = ctx.currentTime + start
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(ctx.destination)
  o.start(t)
  o.stop(t + dur + 0.05)
}

const play = fn => () => {
  if (muted || !ctx || ctx.state !== 'running') return
  try { fn() } catch { /* audio is a nice-to-have */ }
}
const buzz = pattern => { try { navigator.vibrate?.(pattern) } catch {} }

export const sfx = {
  beep: play(() => tone(660, 0, 0.14, { type: 'triangle' })),
  go: play(() => { tone(880, 0, 0.12, { type: 'triangle' }); tone(1320, 0.1, 0.3, { type: 'triangle', vol: 0.22 }) }),
  tick: play(() => tone(1500, 0, 0.04, { type: 'square', vol: 0.04 })),
  lock: play(() => tone(1046, 0, 0.07, { type: 'sine', vol: 0.12 })),
  correct: () => {
    buzz(40)
    play(() => [523, 659, 784, 1568].forEach((f, i) => tone(f, i * 0.07, i === 3 ? 0.4 : 0.2, { type: 'triangle' })))()
  },
  wrong: () => {
    buzz([70, 50, 70])
    play(() => { tone(233, 0, 0.22, { type: 'sawtooth', vol: 0.09, slide: 0.8 }); tone(175, 0.18, 0.35, { type: 'sawtooth', vol: 0.09, slide: 0.7 }) })()
  },
  streak: play(() => [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(f, i * 0.05, 0.18, { type: 'square', vol: 0.06 }))),
  win: play(() => {
    ;[523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.25, { type: 'triangle', vol: 0.2 }))
    ;[523, 659, 784, 1047].forEach(f => tone(f, 0.5, 0.9, { type: 'triangle', vol: 0.1 }))
  }),
  lose: play(() => [392, 370, 349, 330].forEach((f, i) => tone(f, i * 0.22, 0.3, { type: 'triangle', vol: 0.14, slide: i === 3 ? 0.9 : 0 }))),
  trophy: play(() => { tone(1319, 0, 0.12, { type: 'triangle', vol: 0.14 }); tone(1760, 0.08, 0.3, { type: 'sine', vol: 0.12 }) }),
}
