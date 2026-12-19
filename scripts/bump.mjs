// Bumps the ?v= version tags in index.html so browsers fetch fresh files after a deploy.
import { readFileSync, writeFileSync } from 'node:fs'
const file = new URL('../index.html', import.meta.url)
const html = readFileSync(file, 'utf8')
const current = Math.max(...[...html.matchAll(/\?v=(\d+)/g)].map(m => +m[1]))
const next = current + 1
writeFileSync(file, html.replace(/\?v=\d+/g, `?v=${next}`))
console.log(`index.html: v${current} -> v${next}`)
