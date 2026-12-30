// Drives the whole app the way Claude does: over MCP, from an empty home folder to a finished MP4.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const PORT = '4399', base = `http://127.0.0.1:${PORT}`, root = path.resolve(import.meta.dirname, '..')
const env = { ...process.env, EKSENA_PORT: PORT, EKSENA_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'eksena-')) }
let app, claude
const call = async (name, args = {}) => { const r = await claude.callTool({ name, arguments: args }); const text = r.content.at(-1).text; if (r.isError) throw new Error(text); return { ...r, text } }
const key = async () => { const r = (await fetch(`${base}/api/events`)).body.getReader(); const t = new TextDecoder().decode((await r.read()).value); r.cancel(); return /"key":"(\w+)"/.exec(t)[1] }
const page = (color) => `<html><head><style>body{margin:0;background:#000}</style></head><body><script>window.frame = t => { document.body.style.background = t < .5 ? '${color}' : '#fff' }</script></body></html>`

test.before(async () => {
  app = spawn(process.execPath, ['src/server.js'], { cwd: root, env, stdio: 'inherit' })
  claude = new Client({ name: 'claude-test', version: '1' })
  await claude.connect(new StdioClientTransport({ command: process.execPath, args: ['src/mcp.js'], cwd: root, env }))
})
test.after(async () => { await claude.close(); app.kill(); fs.rmSync(env.EKSENA_HOME, { recursive: true, force: true }) })

test('starts with the demo and offers a guide', async () => {
  assert.match((await call('get_guide')).text, /window\.frame/)
  assert.equal(JSON.parse((await call('get_project')).text).scenes.length, 4)
})
test('writes, edits, arranges and shows scenes', async () => {
  await call('new_project', { title: 'Subok', width: 320, height: 240, fps: 30 })
  await call('put_scene', { id: 'a', title: 'A', duration: 1, html: page('#f00'), parts: [{ track: 'visuals', label: 'red', start: 0, end: 5 }] })
  await call('put_scene', { id: 'b', title: 'B', duration: 1, html: page('#0f0'), parts: [] })
  await call('edit_scene', { id: 'b', old_text: '#0f0', new_text: '#00f' })
  await call('arrange_scenes', { scenes: [{ id: 'b' }, { id: 'a', duration: .8 }] })
  const p = JSON.parse((await call('get_project')).text)
  assert.deepEqual(p.scenes.map(s => [s.id, s.start]), [['b', 0], ['a', 1]])
  assert.equal(p.scenes[1].parts[0].end, .8)
  const shots = await call('preview_frames', { times: [.1, 1.1] })
  assert.equal(shots.content.filter(c => c.type === 'image').length, 2)
  assert.notEqual(shots.content[0].data, shots.content[1].data)
  assert.match(shots.text, /No script errors/)
})
test('makes a picture of each scene, and a new one after an edit', async () => {
  const get = async () => { const r = await fetch(`${base}/p/${await key()}/subok/a.thumb`); assert.equal(r.headers.get('content-type'), 'image/jpeg'); return Buffer.from(await r.arrayBuffer()) }
  const [one, again] = await Promise.all([get(), get()])
  assert.ok(one.equals(again))
  await call('edit_scene', { id: 'a', old_text: "'#f00'", new_text: "'#123'" })
  assert.ok(!(await get()).equals(one))
})
test('reports script errors to Claude', async () => {
  await call('put_scene', { id: 'bad', title: 'Bad', duration: .2, html: '<html><head></head><script>window.frame = t => sira()</script></html>', parts: [] })
  assert.match((await call('preview_frames', { times: [1.9] })).text, /bad: .*sira/)
  await call('remove_scene', { id: 'bad' })
  await assert.rejects(call('edit_scene', { id: 'a', old_text: 'wala', new_text: 'x' }), /occurs 0 times/)
})
test('exports an MP4', async () => {
  await call('export_video')
  let s; do { await new Promise(r => setTimeout(r, 300)); s = JSON.parse((await call('export_status')).text) } while (s.status === 'running')
  assert.equal(s.status, 'done', s.error); assert.equal(s.total, 54); assert.ok(fs.statSync(s.path).size > 1000)
})
test('other websites and scene code cannot use the app', async () => {
  assert.equal((await fetch(`${base}/api/call/get_project`, { method: 'POST', body: '{}' })).status, 403)
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404)
  assert.match((await fetch(`${base}/p/${await key()}/subok/a.scene`)).headers.get('content-security-policy'), /^sandbox allow-scripts; default-src 'none'/)
  await assert.rejects(call('add_asset', { path: '/etc/passwd' }), /Unsupported/)
  await assert.rejects(call('put_scene', { id: '../x', title: 'x', duration: 1, html: page('#f00'), parts: [] }), /Invalid/)
})
