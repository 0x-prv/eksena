// Writes the demo's music: 120 bpm, 10.500 s, made from scratch, so nobody else owns it.
import fs from 'node:fs'
const R = 44100, N = R * 10.5, out = new Float64Array(N)
const add = (at, len, f) => { const s = Math.round(at * R); for (let i = 0; i < len * R && s + i < N; i++) out[s + i] += f(i / R) }
let seed = 7; const noise = () => (seed = seed * 16807 % 2147483647) / 1073741823 - 1
const hz = m => 440 * 2 ** ((m - 69) / 12), S = Math.sin, X = Math.exp, W = 2 * Math.PI
const kick = (t, v = .75) => add(t, .35, x => v * S(W * (48 * x + 9 * (1 - X(-x * 28)))) * X(-x * 9))
const hat = (t, v = .1) => add(t, .06, x => v * noise() * X(-x * 70))
const clap = t => add(t, .2, x => .3 * noise() * X(-x * 22))
const gong = (t, m, v = .17) => add(t, 1.1, x => v * X(-x * 5) * (S(W * hz(m) * x) + .45 * S(W * hz(m) * 2.76 * x) * X(-x * 9) + .2 * S(W * hz(m) * 5.4 * x) * X(-x * 20)))
const bass = (t, m) => add(t, .42, x => .3 * Math.tanh(2 * S(W * hz(m) * x)) * X(-x * 4))
for (let i = 0; i < 14; i++) add(.28 + i * .087, .03, x => .16 * noise() * X(-x * 160)) // typing
const tune = [62, 65, 67, 69, 72, 69, 67, 65], root = [38, 38, 41, 43, 38]
for (let b = 0; b < 20; b++) {
  const t = b * .5, full = b >= 5 && b < 19
  if (b === 0 || b >= 3 && b < 19) kick(t); if (full) { hat(t + .25, .13); hat(t + .125, .05); hat(t + .375, .05); bass(t, root[Math.floor(b / 5)]); bass(t + .25, root[Math.floor(b / 5)]) }
  if (full && b % 2) clap(t)
  if (b < 19) { gong(t, tune[b % 8]); if (b > 1) gong(t + .25, tune[(b * 3 + 2) % 8] + (b % 3 ? 0 : 12), .1) }
}
for (const at of [2, 4.5]) add(at, .5, x => .2 * noise() * (x * 2) ** 3)
for (const m of [50, 62, 65, 69, 74]) gong(7.5, m, .13), gong(9.5, m, .15)
kick(7.5, .9); kick(9.5, .9)
const d = Buffer.alloc(44 + N * 2); d.write('RIFF'); d.writeUInt32LE(36 + N * 2, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22); d.writeUInt32LE(R, 24); d.writeUInt32LE(R * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(N * 2, 40)
for (let i = 0; i < N; i++) d.writeInt16LE(Math.round(Math.tanh(out[i]) * 30000), 44 + i * 2)
fs.mkdirSync(new URL('assets/', import.meta.url), { recursive: true }); fs.writeFileSync(new URL('assets/tema.wav', import.meta.url), d)
