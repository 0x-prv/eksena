// Draws the video in a hidden Chrome. The same player page serves the live preview, so both match.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import puppeteer from 'puppeteer-core'
import { duration } from './store.js'

function findChrome() {
  const env = process.env
  const win = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
  const found = [
    env.EKSENA_CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ...win.flatMap(d => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]),
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/pw-browsers/chromium',
  ].find(f => f && fs.existsSync(f))
  if (!found) throw new Error('Chrome or Edge was not found. Install Google Chrome, or set EKSENA_CHROME to its path.')
  return found
}
async function findFfmpeg() {
  const bundled = await import('ffmpeg-static').then(m => m.default, () => null)
  const found = [process.env.EKSENA_FFMPEG, 'ffmpeg', bundled].find(f => f && spawnSync(f, ['-version']).status === 0)
  if (!found) throw new Error('ffmpeg was not found. Install ffmpeg, or set EKSENA_FFMPEG to its path.')
  return found
}

let browser, idle, users = 0
async function withPage(ws, proj, scale, work, only = '') {
  clearTimeout(idle); users++
  let page
  try {
    browser ??= puppeteer.launch({
      executablePath: findChrome(), headless: true,
      args: [
        ...(process.env.EKSENA_NO_SANDBOX || process.platform === 'linux' && process.getuid() === 0 ? ['--no-sandbox'] : []),
        '--disable-dev-shm-usage', '--hide-scrollbars',
        // Scenes are generated code: this browser can reach nothing but this app.
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--force-color-profile=srgb', '--enable-unsafe-swiftshader',
        // Keep scene iframes in the page's process, so a screenshot never catches a stale scene.
        '--disable-features=IsolateSandboxedIframes', '--disable-site-isolation-trials',
      ],
    }).then(b => { b.on('disconnected', () => { browser = null }); return b }, e => { browser = null; throw e })
    page = await (await browser).newPage()
    await page.setViewport({ width: proj.width, height: proj.height, deviceScaleFactor: scale })
    await page.goto(`${ws.origin}/render.html?key=${ws.key}&project=${proj.id}&only=${only}`)
    await page.waitForFunction('window.playerReady', { timeout: 60000 })
    return await work(page)
  } finally {
    await page?.close().catch(() => {})
    if (!--users) idle = setTimeout(async () => { const b = await browser?.catch(() => null); browser = null; b?.close() }, 60000)
  }
}
export async function close() { clearTimeout(idle); const b = await browser?.catch(() => null); browser = null; await b?.close() }

export const stills = (ws, proj, times) => withPage(ws, proj, Math.min(1, 960 / Math.max(proj.width, proj.height)), async page => {
  const images = []
  for (const t of times) {
    await page.evaluate(t => window.seekTo(t), t)
    images.push(await page.screenshot({ type: 'jpeg', quality: 82, encoding: 'base64' }))
  }
  return { images, errors: await page.evaluate(() => window.sceneErrors) }
})

// Any picture asset as a small JPEG, so Claude can look at it.
export const picture = (ws, proj, file) => withPage(ws, { ...proj, width: 400, height: 300 }, 1, page => page.evaluate(async src => {
  const i = new Image(); i.src = src
  await i.decode().catch(() => { throw new Error('That picture could not be opened.') })
  const w = i.naturalWidth || 1000, h = i.naturalHeight || 1000, k = Math.min(1, 1000 / Math.max(w, h)), c = document.createElement('canvas'), g = c.getContext('2d')
  c.width = Math.max(1, w * k); c.height = Math.max(1, h * k); g.fillStyle = '#808080'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height)
  return { data: c.toDataURL('image/jpeg', .85).split(',')[1], width: w, height: h }
}, `/p/${ws.key}/${proj.id}/assets/${file}`), '-')

// Small pictures of scenes, kept until the scene changes.
const making = new Map()
export async function thumb(ws, proj, id) {
  const file = s => ws.store.dir(proj.id, 'thumbs', `${s.id}-${s.rev}-w.jpg`), scene = proj.scenes.find(s => s.id === id)
  if (!scene) throw new Error(`No scene "${id}".`)
  const lane = ws.store.dir(proj.id)
  while (making.has(lane)) await making.get(lane).catch(() => {})
  if (fs.existsSync(file(scene))) return path.basename(file(scene))
  const todo = proj.scenes.filter(s => !fs.existsSync(file(s)))
  const job = withPage(ws, proj, 960 / Math.max(proj.width, proj.height), async page => {
    fs.mkdirSync(ws.store.dir(proj.id, 'thumbs'), { recursive: true })
    let t = 0
    for (const s of todo) {
      await page.evaluate(t => window.seekTo(t), t + s.duration * .6); t += s.duration
      const shot = await page.screenshot({ type: 'jpeg', quality: 80 })
      ws.store.clearThumbs(proj.id, s.id); fs.writeFileSync(file(s), shot)
    }
  }, todo.map(s => s.id).join(','))
  making.set(lane, job)
  try { await job } finally { making.delete(lane) }
  return path.basename(file(scene))
}

export async function exportVideo(ws, proj, { signal, onProgress }) {
  const ffmpeg = await findFfmpeg()
  const seconds = duration(proj), total = Math.round(seconds * proj.fps)
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
  const name = `${proj.id}-${stamp}.mp4`, out = ws.store.dir(proj.id, 'exports', name), part = `${out}.part`
  return withPage(ws, proj, 1, async page => {
    const audio = proj.audio && ws.store.dir(proj.id, 'assets', proj.audio)
    const enc = spawn(ffmpeg, [
      '-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(proj.fps), '-i', '-',
      ...(audio ? ['-i', audio, '-map', '0:v', '-map', '1:a', '-af', `apad,afade=t=out:st=${Math.max(0, seconds - 0.6)}:d=0.6`, '-c:a', 'aac', '-b:a', '192k'] : []),
      '-t', String(total / proj.fps), '-vf', 'scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-movflags', '+faststart', '-f', 'mp4', part,
    ], { stdio: ['pipe', 'ignore', 'pipe'] })
    let err = ''
    enc.stderr.on('data', d => { err += d })
    enc.stdin.on('error', () => {})
    const done = new Promise((res, rej) => { enc.on('error', rej); enc.on('close', code => code ? rej(new Error(`ffmpeg failed: ${err.trim()}`)) : res()) })
    done.catch(() => {})
    try {
      for (let i = 0; i < total; i++) {
        if (signal.aborted) throw new Error('Export cancelled.')
        if (enc.exitCode !== null) break
        await page.evaluate(t => window.seekTo(t), i / proj.fps)
        const shot = await page.screenshot({ type: 'jpeg', quality: 96, optimizeForSpeed: true })
        if (!enc.stdin.write(shot)) await Promise.race([new Promise(r => enc.stdin.once('drain', r)), done])
        onProgress(i + 1, total)
      }
      enc.stdin.end()
      await done
      fs.renameSync(part, out)
      return { name, path: out, errors: await page.evaluate(() => window.sceneErrors) }
    } catch (e) { enc.kill(); await done.catch(() => {}); fs.rmSync(part, { force: true }); throw e }
  })
}
