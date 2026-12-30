// Projects live as plain files, so nothing is locked inside the app:
//   <home>/<project>/project.json, scenes/<id>.html, assets/*, exports/*.mp4
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const HOME = path.resolve(process.env.EKSENA_HOME || path.join(os.homedir(), 'Eksena'))
export const TRACKS = ['visuals', 'text', 'camera', 'light']
export const ASSET_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg',
  woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', glb: 'model/gltf-binary', json: 'application/json',
}
export const extOf = f => path.extname(f).slice(1).toLowerCase()
export const isAudio = f => (ASSET_TYPES[extOf(f)] || '').startsWith('audio/')
export const slug = s => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)

export function checkId(id, what = 'id') {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(id)) throw new Error(`Invalid ${what} "${id}": use lowercase letters, digits and hyphens.`)
  return id
}
export const dir = (p, ...rest) => path.join(HOME, checkId(p, 'project'), ...rest)

function writeSafe(file, data) { // never leave a half-written file behind
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}
export const exists = p => fs.existsSync(dir(p, 'project.json'))
export const load = p => {
  if (!exists(p)) throw new Error(`No project "${p}".`)
  return JSON.parse(fs.readFileSync(dir(p, 'project.json'), 'utf8'))
}
export const save = proj => writeSafe(dir(proj.id, 'project.json'), JSON.stringify(proj, null, 2))
export const list = () => fs.readdirSync(HOME, { withFileTypes: true })
  .filter(d => d.isDirectory() && /^[a-z0-9][a-z0-9-]*$/.test(d.name) && exists(d.name))
  .map(d => ({ id: d.name, title: load(d.name).title, at: fs.statSync(dir(d.name, 'project.json')).mtimeMs }))
  .sort((a, b) => b.at - a.at)

export function create(title, { width = 1920, height = 1080, fps = 30 } = {}) {
  const base = slug(title) || 'project'
  let id = base
  for (let n = 2; fs.existsSync(dir(id)); n++) id = `${base}-${n}`
  for (const d of ['scenes', 'assets', 'exports']) fs.mkdirSync(dir(id, d), { recursive: true })
  const proj = { id, title, width, height, fps, audio: null, scenes: [] }
  save(proj)
  return proj
}
export const readScene = (p, id) => fs.readFileSync(dir(p, 'scenes', `${checkId(id, 'scene id')}.html`), 'utf8')
export const writeScene = (p, id, html) => writeSafe(dir(p, 'scenes', `${checkId(id, 'scene id')}.html`), html)
export const deleteScene = (p, id) => fs.rmSync(dir(p, 'scenes', `${checkId(id, 'scene id')}.html`), { force: true })

export function clearThumbs(p, id) {
  const d = dir(p, 'thumbs')
  if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (f.replace(/-\d+\.jpg$/, '') === id) fs.rmSync(path.join(d, f), { force: true })
}

export function assetName(name) {
  const ext = extOf(name)
  if (!ASSET_TYPES[ext]) throw new Error(`Unsupported file type ".${ext}". Allowed: ${Object.keys(ASSET_TYPES).join(', ')}.`)
  return `${slug(path.basename(name, path.extname(name))) || 'file'}.${ext}`
}
export const assets = p => fs.readdirSync(dir(p, 'assets')).filter(f => ASSET_TYPES[extOf(f)])
export const duration = proj => proj.scenes.reduce((n, s) => n + s.duration, 0)

export function init() {
  fs.mkdirSync(HOME, { recursive: true })
  if (list().length) return
  const proj = create('Ikaw ang may eksena')
  const demo = path.join(APP, 'demo')
  if (!fs.existsSync(path.join(demo, 'project.json'))) return
  fs.cpSync(path.join(demo, 'scenes'), dir(proj.id, 'scenes'), { recursive: true })
  fs.cpSync(path.join(demo, 'assets'), dir(proj.id, 'assets'), { recursive: true })
  save({ ...proj, ...JSON.parse(fs.readFileSync(path.join(demo, 'project.json'), 'utf8')), id: proj.id })
}
