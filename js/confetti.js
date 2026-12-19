// Lightweight confetti in the mood-board palette: four-pointed sparkles, dots and paper strips.

const COLORS = ['#e8b84a', '#e0457b', '#f6ebd3', '#9ab03a', '#e07a2a', '#2a9d8f', '#ff8fb8', '#c9a227']
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

let canvas = null
let c2d = null
let parts = []
let running = false

function setup() {
  if (canvas) return
  canvas = document.createElement('canvas')
  canvas.className = 'confetti'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.appendChild(canvas)
  c2d = canvas.getContext('2d')
  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = innerWidth * dpr
    canvas.height = innerHeight * dpr
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  size()
  addEventListener('resize', size)
}

function sparklePath(ctx, r) {
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0)
  ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r)
  ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r, 0)
  ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r)
  ctx.fill()
}

function spawn(x, y, n, { spread = Math.PI * 2, angle = -Math.PI / 2, speed = 9 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = angle + (Math.random() - 0.5) * spread
    const v = speed * (0.45 + Math.random() * 0.75)
    parts.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      r: 4 + Math.random() * 6,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      shape: ['spark', 'spark', 'dot', 'strip'][Math.floor(Math.random() * 4)],
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      life: 1,
      decay: 0.006 + Math.random() * 0.008,
    })
  }
  if (!running) { running = true; requestAnimationFrame(frame) }
}

function frame() {
  c2d.clearRect(0, 0, innerWidth, innerHeight)
  parts = parts.filter(p => p.life > 0 && p.y < innerHeight + 40)
  for (const p of parts) {
    p.vy += 0.22
    p.vx *= 0.985
    p.vy *= 0.985
    p.x += p.vx
    p.y += p.vy
    p.rot += p.vr
    p.life -= p.decay
    c2d.save()
    c2d.globalAlpha = Math.max(0, Math.min(1, p.life * 1.5))
    c2d.translate(p.x, p.y)
    c2d.rotate(p.rot)
    c2d.fillStyle = p.color
    if (p.shape === 'spark') sparklePath(c2d, p.r * 1.3)
    else if (p.shape === 'dot') { c2d.beginPath(); c2d.arc(0, 0, p.r * 0.55, 0, Math.PI * 2); c2d.fill() }
    else c2d.fillRect(-p.r, -p.r * 0.3, p.r * 2, p.r * 0.6)
    c2d.restore()
  }
  if (parts.length) requestAnimationFrame(frame)
  else { running = false; c2d.clearRect(0, 0, innerWidth, innerHeight) }
}

/** A burst from an element (or the screen centre). */
export function burst(el, n = 40) {
  if (reduced) return
  setup()
  const r = el?.getBoundingClientRect?.()
  const x = r ? r.left + r.width / 2 : innerWidth / 2
  const y = r ? r.top + r.height / 2 : innerHeight / 2
  spawn(x, y, n, { speed: 8 })
}

/** Confetti raining down from the top for a few seconds. */
export function shower(ms = 2600) {
  if (reduced) return
  setup()
  const end = performance.now() + ms
  const tick = () => {
    spawn(Math.random() * innerWidth, -10, 6, { angle: Math.PI / 2, spread: 0.9, speed: 3 })
    if (performance.now() < end) setTimeout(tick, 60)
  }
  // Two cannons from the bottom corners, then the rain.
  spawn(0, innerHeight, 60, { angle: -Math.PI / 3, spread: 0.6, speed: 16 })
  spawn(innerWidth, innerHeight, 60, { angle: (-2 * Math.PI) / 3, spread: 0.6, speed: 16 })
  tick()
}
