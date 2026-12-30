import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import * as store from './store.js'
import { makeOps } from './ops.js'
import { close as closeRender, thumb } from './render.js'

const PORT = Number(process.env.EKSENA_PORT || 4321)
const origin = () => `http://127.0.0.1:${PORT}`
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`])
const TYPES = { ...store.ASSET_TYPES, html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', mp4: 'video/mp4' }

const logs = [], clients = new Set()
let logId = 0, agent = null, pending
const log = (who, track, text) => { logs.push({ id: ++logId, at: Date.now(), who, track, text }); if (logs.length > 200) logs.shift() }
const online = () => !!agent && Date.now() - agent.at < 25000
const snapshot = () => ({ ...app.state(), log: logs, agent: online() ? agent.name : null, mcpPath: path.join(store.APP, 'src', 'mcp.js') })
const changed = () => { pending ??= setTimeout(() => { pending = null; const msg = `data: ${JSON.stringify(snapshot())}\n\n`; for (const c of clients) c.write(msg) }, 15) }
const app = makeOps({ origin, changed, log })
let wasOnline = false
setInterval(() => { if (online() !== wasOnline) { wasOnline = online(); changed() } }, 3000).unref()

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
const sceneHeaders = () => ({
  'content-security-policy': `sandbox allow-scripts; default-src 'none'; script-src ${origin()} http://localhost:${PORT} 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline' ${origin()} http://localhost:${PORT}; img-src ${origin()} http://localhost:${PORT} data: blob:; font-src ${origin()} http://localhost:${PORT} data:; media-src ${origin()} http://localhost:${PORT} data: blob:; connect-src ${origin()}/p/ ${origin()}/lib/ http://localhost:${PORT}/p/ http://localhost:${PORT}/lib/ data: blob:`,
  'content-type': TYPES.html, 'cache-control': 'no-store',
})

const server = http.createServer(async (req, res) => {
  try {
    // Refuse other sites that point a hostname at this machine.
    if (!HOSTS.has(req.headers.host)) return json(res, 403, { error: 'Forbidden host' })
    const url = new URL(req.url, origin()), p = decodeURIComponent(url.pathname)
    if (req.method === 'POST') {
      // Browsers cannot send this header cross-site without a preflight, which is never granted.
      const who = req.headers['x-eksena-client']
      if (!who) return json(res, 403, { error: 'Missing client header' })
      if (p === '/api/hello') { const b = JSON.parse(await body(req, 1e4)); agent = { name: String(b.name).slice(0, 60), at: Date.now() }; if (!wasOnline) { wasOnline = true; changed() } return json(res, 200, { ok: true }) }
      if (p === '/api/upload') return json(res, 200, app.upload(url.searchParams.get('name') || '', await body(req, 200e6), who))
      const op = p.startsWith('/api/call/') && p.slice(10)
      if (!op || !Object.hasOwn(app.ops, op)) return json(res, 404, { error: 'Unknown action' })
      return json(res, 200, await app.ops[op](JSON.parse((await body(req, 5e6)).toString() || '{}'), who))
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' })
    if (p === '/api/ping') return json(res, 200, { app: 'eksena' })
    if (p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      res.write(`data: ${JSON.stringify(snapshot())}\n\n`)
      clients.add(res); req.on('close', () => clients.delete(res)); return
    }
    const cors = req.headers.origin === 'null' ? { 'access-control-allow-origin': 'null' } : {}
    let m
    if ((m = /^\/p\/([^/]+)\/project$/.exec(p))) return json(res, 200, store.load(m[1]))
    if ((m = /^\/p\/([^/]+)\/([^/]+)\.scene$/.exec(p))) {
      const html = store.readScene(m[1], m[2]), tag = '<script src="/runtime.js"></script>'
      res.writeHead(200, sceneHeaders())
      return res.end(/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, h => h + tag) : `<!doctype html><head>${tag}</head>${html}`)
    }
    if ((m = /^\/p\/([^/]+)\/([^/]+)\.thumb$/.exec(p))) return sendFile(req, res, store.dir(m[1], 'thumbs'), await thumb(origin(), store.load(m[1]), m[2]))
    if ((m = /^\/p\/([^/]+)\/assets\/([^/]+)$/.exec(p))) return sendFile(req, res, store.dir(m[1], 'assets'), m[2], { ...cors, 'content-security-policy': "script-src 'none'" })
    if ((m = /^\/p\/([^/]+)\/exports\/([^/]+)$/.exec(p))) return sendFile(req, res, store.dir(m[1], 'exports'), m[2], { 'content-disposition': `attachment; filename="${m[2].replace(/[^\w.-]/g, '')}"` })
    if ((m = /^\/lib\/three\/(.+)$/.exec(p))) return sendFile(req, res, path.join(store.APP, 'node_modules/three/build'), m[1], cors)
    return sendFile(req, res, path.join(store.APP, 'web'), p === '/' ? 'index.html' : p.slice(1))
  } catch (e) {
    if (!res.headersSent) json(res, 400, { error: e.message }); else res.destroy()
  }
})
function openBrowser() {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [origin()]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', origin()]] : ['xdg-open', [origin()]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}
server.on('error', async e => {
  if (e.code !== 'EADDRINUSE') throw e
  const ours = await fetch(`${origin()}/api/ping`).then(r => r.json()).then(j => j.app === 'eksena', () => false)
  if (!ours) { console.error(`Port ${PORT} is used by another app. Set EKSENA_PORT to another number.`); process.exit(1) }
  console.log(`Eksena is already running: ${origin()}`)
  if (process.argv.includes('--open')) openBrowser()
  setTimeout(() => process.exit(0), 300)
})
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Eksena is running: ${origin()}\nProjects: ${store.HOME}`)
  if (process.argv.includes('--open')) openBrowser()
})
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await closeRender(); process.exit(0) })
