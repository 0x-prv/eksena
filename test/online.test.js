// The online version: sign-in, separate work, and the chat, against a stand-in for the Claude API.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fakeClaude, scene } from './fake-claude.js'

const PORT = '4398', base = `http://127.0.0.1:${PORT}`, root = path.resolve(import.meta.dirname, '..')
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'eksena-online-'))
const env = { ...process.env, PORT, EKSENA_PORT: '', EKSENA_HOME: HOME, EKSENA_USERS: 'ana:mahabang-password, ben:ibang-password-po', EKSENA_DAILY_LIMIT_USD: '1', ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: 'http://127.0.0.1:4397' }
let app, claude; const cookies = {}
const post = (where, body, who) => fetch(`${base}/api/${where}`, { method: 'POST', headers: { 'x-eksena-client': 'you', ...(who ? { cookie: cookies[who] } : {}) }, body: JSON.stringify(body || {}) })
const state = async who => { const r = (await fetch(`${base}/api/events`, { headers: { cookie: cookies[who] } })).body.getReader(); let t = ''; while (!t.includes('\n\n')) t += new TextDecoder().decode((await r.read()).value); r.cancel(); return JSON.parse(t.split('\n\n')[0].slice(6)) }
const settled = async who => { for (let i = 0; i < 150; i++) { const s = await state(who); if (!s.chat.running) return s; await new Promise(r => setTimeout(r, 100)) } throw new Error('Chat never finished') }

test.before(async () => {
  claude = fakeClaude(4397)
  app = spawn(process.execPath, ['src/server.js'], { cwd: root, env, stdio: 'inherit' })
  for (let i = 0; i < 50; i++) { if (await fetch(`${base}/api/ping`).then(r => r.ok, () => false)) break; await new Promise(r => setTimeout(r, 100)) }
})
test.after(() => { app.kill(); claude.close(); fs.rmSync(HOME, { recursive: true, force: true }) })

test('shows nothing without signing in', async () => {
  assert.match(await (await fetch(base)).text(), /Sign in/)
  assert.equal((await fetch(`${base}/api/events`)).status, 401)
  assert.equal((await post('call/get_project')).status, 401)
  assert.equal((await post('login', { name: 'ana', password: 'mali' })).status, 400)
  assert.equal((await fetch(`${base}/api/events`, { headers: { cookie: `eksena=ana.${Date.now() + 1e9}.${'0'.repeat(64)}` } })).status, 401)
  for (const [name, password] of [['ana', 'mahabang-password'], ['ben', 'ibang-password-po']]) { const r = await post('login', { name, password }); assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/); cookies[name] = r.headers.get('set-cookie').split(';')[0] }
})
test('refuses actions that touch the server itself', async () => {
  assert.equal((await post('call/add_asset', { path: '/etc/hosts' }, 'ana')).status, 404)
  assert.equal((await post('hello', { name: 'x' }, 'ana')).status, 404)
  assert.ok(!JSON.stringify(await state('ana')).includes(HOME))
})
test('makes a video from a message, and keeps the sample and other people out of it', async () => {
  claude.script.push(
    { text: 'Gagawa ako ng dalawang eksena.', tools: [['set_project', { title: 'Kape Tala', width: 1080, height: 1920 }], ['put_scene', { id: 'una', title: 'Una', duration: 1, parts: [], html: scene('#a33') }]] },
    { tools: [['preview_frames', { times: [.5] }], ['put_scene', { id: 'una' }]] },
    { text: 'Tapos na ang video mo.' })
  assert.equal((await post('chat/send', { text: 'Video para sa Kape Tala' }, 'ana')).status, 200)
  const s = await settled('ana')
  assert.equal(s.project.title, 'Kape Tala'); assert.equal(s.project.height, 1920); assert.deepEqual(s.project.scenes.map(x => x.id), ['una'])
  assert.deepEqual(s.chat.messages.map(m => m.role), ['user', 'assistant', 'did', 'did', 'did', 'did', 'assistant'])
  assert.equal(s.projects.length, 2)
  const [one, two, three] = claude.requests
  assert.equal(one.model, 'claude-opus-5-6'); assert.ok(one.tools.every(t => t.eager_input_streaming && !t.input_schema.$schema))
  assert.deepEqual(two.messages.slice(0, one.messages.length), one.messages); assert.deepEqual(three.messages.slice(0, two.messages.length), two.messages)
  const [seen, bad] = three.messages.at(-1).content
  assert.equal(seen.content[0].type, 'image'); assert.match(seen.content.at(-1).text, /No script errors/); assert.equal(bad.is_error, true); assert.match(bad.content, /Invalid input/)
  assert.ok(Math.abs(s.chat.spent - 3 * (.004 + .02)) < 1e-6)
  const b = await state('ben'); assert.equal(b.projects.length, 1); assert.equal(b.chat.messages.length, 0); assert.notEqual(b.project.key, s.project.key)
})
test('can be stopped, and goes on after', async () => {
  claude.script.push({ text: 'Sandali', hang: true })
  await post('chat/send', { text: 'Baguhin ang kulay' }, 'ana'); await new Promise(r => setTimeout(r, 300))
  assert.equal((await post('chat/send', { text: 'isa pa' }, 'ana')).status, 400)
  await post('chat/stop', {}, 'ana'); let s = await settled('ana')
  assert.deepEqual(s.chat.messages.at(-1), { role: 'notice', text: 'Stopped.' })
  await post('chat/send', { text: 'Tuloy' }, 'ana'); s = await settled('ana')
  assert.equal(s.chat.messages.at(-1).text, 'Tapos na.')
})
test('explains a refused key and an unfinished step', async () => {
  claude.script.push({ status: 401 }); await post('chat/send', { text: 'a' }, 'ana')
  assert.match((await settled('ana')).chat.messages.at(-1).text, /API key does not work/)
  claude.script.push({ tools: [['remove_scene', { id: 'una' }]], stop: 'max_tokens' }); await post('chat/send', { text: 'b' }, 'ana')
  const s = await settled('ana'); assert.match(s.chat.messages.at(-1).text, /ran out of room/); assert.equal(s.project.scenes.length, 1)
})
test('stops at the daily limit, for everyone together', async () => {
  claude.script.push({ text: 'Mahal', out: 45000 }); await post('chat/send', { text: 'c' }, 'ana'); await settled('ana')
  const n = claude.requests.length; await post('chat/send', { text: 'd' }, 'ben'); const s = await settled('ben')
  assert.match(s.chat.messages.at(-1).text, /limit of \$1\.00/); assert.equal(claude.requests.length, n)
})
test('blocks guessing passwords', async () => {
  let r; for (let i = 0; i < 11; i++) r = await post('login', { name: 'ben', password: `hula${i}` })
  assert.match((await r.json()).error, /Too many tries/)
})
test('will not go online with a weak password', async () => {
  const p = spawn(process.execPath, ['src/server.js'], { cwd: root, env: { ...env, PORT: '4396', EKSENA_USERS: 'ana:123' }, stdio: 'ignore' })
  assert.equal(await new Promise(r => p.on('exit', r)), 1)
})
