import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import * as store from './store.js'
import { openAuth } from './auth.js'
import { openSpend } from './spend.js'
import { openChat } from './chat.js'
import { makeOps } from './ops.js'
import { close as closeRender, thumb } from './render.js'

// Online when there are people who may sign in. Otherwise this is the version for one person's own computer.
const USERS = process.env.EKSENA_USERS, ONLINE = USERS !== undefined
const PORT = Number(process.env.EKSENA_PORT || ONLINE && process.env.PORT || 4321)
const home = `http://127.0.0.1:${PORT}`
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`])
const TYPES = { ...store.ASSET_TYPES, html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', mp4: 'video/mp4' }
const setting = (name, fallback) => { const v = Number(process.env[name] || fallback); if (!(v >= 0)) throw new Error(`${name} must be a number.`); return v }

fs.mkdirSync(store.HOME, { recursive: true })
let auth, spend
try {
  if (ONLINE) auth = openAuth(store.HOME, USERS)
  spend = openSpend(path.join(store.HOME, 'spend.json'), setting('EKSENA_DAILY_LIMIT_USD', 5), process.env.EKSENA_TIMEZONE || 'Asia/Manila')
} catch (e) { console.error(e.message); process.exit(1) }
const CHAT = !!process.env.ANTHROPIC_API_KEY

// Each person gets their own projects, activity and chat. The key is in the address of their files,
// because scenes run without cookies; it changes at every start.
const spaces = new Map(), byKey = new Map()
function openSpace(name, folder) {
  const ws = { name, store: store.openStore(folder), key: crypto.randomBytes(16).toString('hex'), origin: home, clients: new Set(), logs: [], agent: null }
  let logId = 0, pending
  const log = (who, track, text, project) => { ws.logs.push({ id: ++logId, at: Date.now(), who, track, text, project }); if (ws.logs.length > 400) ws.logs.shift() }
  const send = (event, data) => { const msg = `${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`; for (const c of ws.clients) c.write(msg) }
  ws.online = () => !!ws.agent && Date.now() - ws.agent.at < 25000
  ws.snapshot = () => {
    const s = ws.app.state(), now = s.project.id
    s.project.key = ws.key
    return { ...s, log: ws.logs.filter(l => l.project === now), agent: ws.online() ? ws.agent.name : null, user: ONLINE ? name : null,
      mcpPath: ONLINE ? null : path.join(store.APP, 'src', 'mcp.js'), chat: ws.chat ? ws.chat.state(now) : null }
  }
  ws.changed = () => { pending ??= setTimeout(() => { pending = null; send('', ws.snapshot()) }, 15) }
  ws.app = makeOps({ ws, changed: ws.changed, log, local: !ONLINE })
  ws.chat = CHAT ? openChat({ ws, app: ws.app, spend, changed: () => { for (const s of spaces.values()) s.changed() }, tell: d => send('chat', d) }) : null
  spaces.set(name, ws); byKey.set(ws.key, ws); return ws
}
if (ONLINE) for (const n of auth.names) openSpace(n, path.join(store.HOME, n)); else openSpace('you', store.HOME)
setInterval(() => { for (const ws of spaces.values()) { if (ws.online() !== ws.was) { ws.was = ws.online(); ws.changed() } for (const c of ws.clients) c.write(':\n\n') } }, 5000).unref()
// Online, only what the editor itself uses: nothing that takes a path on the server.
const ALLOWED = ONLINE ? new Set(['get_project', 'list_projects', 'new_project', 'open_project', 'read_scene', 'arrange_scenes', 'remove_scene', 'set_audio', 'set_project', 'export_video', 'export_status', 'cancel_export']) : null

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
async function body(req, limit) {
  const parts = []; let size = 0
  for await (const c of req) { if ((size += c.length) > limit) throw new Error('That file is too large.'); parts.push(c) }
  return Buffer.concat(parts)
}
function sendFile(req, res, root, rel, headers = {}) {
  const file = path.resolve(root, rel), st = file.startsWith(root + path.sep) && fs.statSync(file, { throwIfNoEntry: false })
  if (!st || !st.isFile()) return json(res, 404, { error: 'Not found' })
  const h = { 'content-type': TYPES[store.extOf(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', ...headers }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  let start = 0, end = st.size - 1, code = 200
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]) } else start = Math.max(0, st.size - +m[2])
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end() }
    code = 206; h['content-range'] = `bytes ${start}-${end}/${st.size}`
  }
  res.writeHead(code, { ...h, 'content-length': st.size ? end - start + 1 : 0 })
  if (!st.size) return res.end()
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res)
}
// Scenes are generated code. They run without an origin and cannot reach the network or this app's API.
function sceneHeaders(site) {
  return {
    'content-security-policy': `sandbox allow-scripts; default-src 'none'; script-src ${site} 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline' ${site}; img-src ${site} data: blob:; font-src ${site} data:; media-src ${site} data: blob:; connect-src ${site}/p/ ${site}/lib/ data: blob:`,
    'content-type': TYPES.html, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
  }
}
// The same font everywhere, so the preview and the MP4 match on every computer.
const FONT = `<style>${[['latin-ext', 'U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20C0'], ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02DC,U+2000-206F,U+2122,U+2191-2193,U+2212']].map(([n, r]) => `@font-face{font-family:Inter;font-weight:100 900;src:url(/lib/fonts/inter-${n}-wght-normal.woff2) format('woff2');unicode-range:${r}}`).join('')}</style>`
const PAGE = { 'content-security-policy': "frame-ancestors 'none'", 'referrer-policy': 'no-referrer' }

const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || '', inside = HOSTS.has(host)
    // On a personal computer, refuse other sites that point a hostname at this machine.
    if (ONLINE ? !/^[\w.-]+(:\d+)?$/.test(host) : !inside) return json(res, 403, { error: 'Forbidden host' })
    const https = !inside && req.headers['x-forwarded-proto']?.split(',')[0].trim() === 'https', site = `${https ? 'https' : 'http'}://${host}`
    const url = new URL(req.url, home), p = decodeURIComponent(url.pathname)
    const ws = spaces.get(ONLINE ? auth.who(req.headers.cookie) : 'you')
    if (req.method === 'POST') {
      // Browsers cannot send this header cross-site without a preflight, which is never granted.
      const who = req.headers['x-eksena-client'], read = async limit => JSON.parse((await body(req, limit)).toString() || '{}')
      if (!who) return json(res, 403, { error: 'Missing client header' })
      if (ONLINE && p === '/api/login') {
        const b = await read(1e4), address = req.headers['x-forwarded-for']?.split(',').at(-1).trim() || req.socket.remoteAddress
        res.setHeader('set-cookie', auth.login(b.name, b.password, address) + (https ? '; Secure' : '')); return json(res, 200, { ok: true })
      }
      if (ONLINE && p === '/api/logout') { res.setHeader('set-cookie', 'eksena=; Path=/; HttpOnly; Max-Age=0'); return json(res, 200, { ok: true }) }
      if (!ws) return json(res, 401, { error: 'Sign in again.' })
      if (p === '/api/hello' && !ONLINE) { const b = await read(1e4); ws.agent = { name: String(b.name).slice(0, 60), at: Date.now() }; if (!ws.was) { ws.was = true; ws.changed() } return json(res, 200, { ok: true }) }
      if (p === '/api/upload') return json(res, 200, ws.app.upload(url.searchParams.get('name') || '', await body(req, ONLINE ? 60e6 : 200e6), who))
      if (p.startsWith('/api/chat/') && ws.chat) {
        const b = await read(1e5), act = p.slice(10)
        return act === 'send' ? json(res, 200, ws.chat.send(b.text)) : act === 'stop' ? json(res, 200, ws.chat.stop()) : act === 'clear' ? json(res, 200, ws.chat.clear()) : json(res, 404, { error: 'Unknown action' })
      }
      const op = p.startsWith('/api/call/') && p.slice(10)
      if (!op || !Object.hasOwn(ws.app.ops, op) || ALLOWED && !ALLOWED.has(op)) return json(res, 404, { error: 'Unknown action' })
      return json(res, 200, await ws.app.ops[op](await read(5e6), who))
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' })
    if (p === '/api/ping') return json(res, 200, { app: 'eksena' })
    if (p === '/api/events') {
      if (!ws) return json(res, 401, { error: 'Sign in again.' })
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      res.write(`data: ${JSON.stringify(ws.snapshot())}\n\n`)
      ws.clients.add(res); req.on('close', () => ws.clients.delete(res)); return
    }
    const cors = req.headers.origin === 'null' ? { 'access-control-allow-origin': 'null' } : {}
    let m
    if ((m = /^\/p\/([0-9a-f]{32})\/([^/]+)\/(.+)$/.exec(p))) {
      const w = byKey.get(m[1]), [, , id, rest] = m
      if (!w) return json(res, 404, { error: 'Not found' })
      if (rest === 'project') return json(res, 200, w.store.load(id))
      if ((m = /^([^/]+)\.scene$/.exec(rest))) {
        const html = w.store.readScene(id, m[1]), tag = FONT + '<script src="/runtime.js"></script>'
        res.writeHead(200, sceneHeaders(site))
        return res.end(/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, h => h + tag) : `<!doctype html><head>${tag}</head>${html}`)
      }
      if ((m = /^([^/]+)\.thumb$/.exec(rest))) return sendFile(req, res, w.store.dir(id, 'thumbs'), await thumb(w, w.store.load(id), m[1]))
      if ((m = /^assets\/([^/]+)$/.exec(rest))) return sendFile(req, res, w.store.dir(id, 'assets'), m[1], { ...cors, 'content-security-policy': "script-src 'none'" })
      if ((m = /^exports\/([^/]+)$/.exec(rest))) return sendFile(req, res, w.store.dir(id, 'exports'), m[1], { 'content-disposition': `attachment; filename="${m[1].replace(/[^\w.-]/g, '')}"` })
      return json(res, 404, { error: 'Not found' })
    }
    if ((m = /^\/lib\/three\/(.+)$/.exec(p))) return sendFile(req, res, path.join(store.APP, 'node_modules/three/build'), m[1], cors)
    if ((m = /^\/lib\/fonts\/([\w-]+\.woff2)$/.exec(p))) return sendFile(req, res, path.join(store.APP, 'node_modules/@fontsource-variable/inter/files'), m[1], cors)
    const page = p === '/' ? (ws ? 'index.html' : 'login.html') : p.slice(1)
    return sendFile(req, res, path.join(store.APP, 'web'), page, page.endsWith('.html') ? PAGE : {})
  } catch (e) {
    if (!res.headersSent) json(res, 400, { error: e.code?.startsWith?.('E') ? 'That could not be opened.' : e.message }); else res.destroy()
  }
})
function openBrowser() {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [home]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', home]] : ['xdg-open', [home]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}
server.on('error', async e => {
  if (e.code !== 'EADDRINUSE') throw e
  const ours = await fetch(`${home}/api/ping`).then(r => r.json()).then(j => j.app === 'eksena', () => false)
  if (!ours) { console.error(`Port ${PORT} is used by another app. Set EKSENA_PORT to another number.`); process.exit(1) }
  console.log(`Eksena is already running: ${home}`)
  if (process.argv.includes('--open')) openBrowser()
  setTimeout(() => process.exit(0), 300)
})
server.listen(PORT, ONLINE ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(ONLINE ? `Eksena is online on port ${PORT} for ${auth.names.join(', ')}. Chat: ${CHAT ? `on, $${spend.limit} a day` : 'off, ANTHROPIC_API_KEY is not set'}` : `Eksena is running: ${home}\nProjects: ${store.HOME}`)
  if (process.argv.includes('--open')) openBrowser()
})
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await closeRender(); process.exit(0) })
