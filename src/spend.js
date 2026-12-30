// Counts what the chat costs and stops it at the daily limit.
import fs from 'node:fs'
import { writeSafe } from './store.js'

// US dollars per million tokens: input, output, cache read. A 5-minute cache write costs 1.25 x input.
const PRICES = {
  'claude-opus-5-6': [4, 20, .2], 'claude-opus-5-5': [4, 20, .2], 'claude-opus-5': [5, 25, .5], 'claude-opus-4-8': [5, 25, .5],
  'claude-sonnet-5-6': [2, 10, .1], 'claude-sonnet-5-5': [2, 10, .1], 'claude-sonnet-5': [2, 10, .2], 'claude-fable-5-2': [8, 40, .2],
}
const HIGHEST = [10, 50, 1] // for a model not listed here: better to stop early than late
export const priceOf = model => PRICES[model] || HIGHEST
export function costOf(model, usage) {
  const one = (m, u) => { const [i, o, r] = priceOf(m); return ((u.input_tokens || 0) * i + (u.cache_creation_input_tokens || 0) * i * 1.25 + (u.cache_read_input_tokens || 0) * r + (u.output_tokens || 0) * o) / 1e6 }
  // When another model stepped in, each attempt is listed and billed separately.
  return usage.iterations?.length ? usage.iterations.reduce((n, x) => n + one(x.model || model, x), 0) : one(model, usage)
}
export function openSpend(file, limit, zone) {
  const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date())
  let all = {}
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { if (e.code !== 'ENOENT') throw new Error(`Cannot read ${file}: ${e.message}`) }
  const today = () => Object.values(all[day()] || {}).reduce((a, b) => a + b, 0)
  return {
    limit, today, left: () => Math.max(0, limit - today()),
    add(who, usd) { const d = all[day()] ??= {}; d[who] = (d[who] || 0) + usd; writeSafe(file, JSON.stringify(all, null, 1)) },
  }
}
