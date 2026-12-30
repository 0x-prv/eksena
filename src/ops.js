// Everything that can be done to a project. The editor and Claude both go through here.
import fs from 'node:fs'
import path from 'node:path'
import { TRACKS, assetName, checkId, duration as length, isAudio, ASSET_TYPES, extOf } from './store.js'
import * as render from './render.js'

const num = (v, min, max, what) => { if (typeof v !== 'number' || !(v >= min && v <= max)) throw new Error(`${what} must be a number from ${min} to ${max}.`); return v }

export function makeOps({ ws, changed, log: write, local }) {
  const store = ws.store
  let current = store.list()[0]?.id
  const state = { export: null, focus: null }
  let abort
  let target = null // set while Claude's chat works on a project that may not be the one on screen
  const pid = () => target ?? current, proj = () => store.load(pid())
  const log = (who, track, text) => write(who, track, text, pid())
  const find = (p, id) => { const s = p.scenes.find(s => s.id === id); if (!s) throw new Error(`No scene "${id}". Scenes: ${p.scenes.map(s => s.id).join(', ') || 'none'}.`); return s }
  const startOf = (p, id) => { let t = 0; for (const s of p.scenes) { if (s.id === id) return t; t += s.duration } }
  const commit = (p, focus) => { store.save(p); if (focus && pid() === current) state.focus = { id: focus, n: (state.focus?.n || 0) + 1 }; changed() }
  const cleanParts = (parts, duration) => (parts || []).map(x => {
    if (!TRACKS.includes(x.track)) throw new Error(`Unknown track "${x.track}". Tracks: ${TRACKS.join(', ')}.`)
    const start = num(x.start, 0, duration, 'part start')
    return { track: x.track, label: String(x.label).slice(0, 40), start, end: Math.max(start, Math.min(duration, num(x.end, 0, 600, 'part end'))) }
  })
  const summary = () => {
    const p = proj(); let t = 0
    return { ...p, duration: length(p), scenes: p.scenes.map(s => { const start = t; t += s.duration; return { ...s, start } }), assets: store.assets(p.id), ...(local ? { folder: store.dir(p.id) } : {}) }
  }

  const ops = {
    get_project: () => summary(),
    list_projects: () => ({ current, projects: store.list() }),
    new_project({ title, width = 1920, height = 1080, fps = 30 }, who) {
      if (!String(title || '').trim()) throw new Error('Give the project a title.')
      for (const n of [width, height]) if (num(n, 240, 3840, 'Size') % 2) throw new Error('Width and height must be even numbers.')
      const p = store.create(String(title).trim().slice(0, 80), { width, height, fps: num(fps, 12, 60, 'fps') })
      current = p.id; state.focus = null
      log(who, 'project', `Started "${p.title}"`); changed()
      return summary()
    },
    set_project({ title, width, height, fps }, who) {
      const p = proj()
      if (title !== undefined) p.title = String(title).trim().slice(0, 80) || p.title
      for (const [k, v] of Object.entries({ width, height })) if (v !== undefined) { if (num(v, 240, 3840, k) % 2) throw new Error(`${k} must be even.`); p[k] = v }
      if (fps !== undefined) p.fps = num(fps, 12, 60, 'fps')
      log(who, 'project', `${p.title}, ${p.width} × ${p.height}`); commit(p)
      return summary()
    },
    async view_asset({ file }, who) {
      const p = proj()
      if (!store.assets(p.id).includes(file) || !/^image\//.test(ASSET_TYPES[extOf(file)])) throw new Error(`"${file}" is not a picture in this project. Assets: ${store.assets(p.id).join(', ') || 'none'}.`)
      log(who, 'review', `Looking at ${file}`); changed()
      return render.picture(ws, p, file)
    },
    open_project({ id }, who) {
      const p = store.load(id); current = id; state.focus = null
      log(who, 'project', `Opened "${p.title}"`); changed()
      return summary()
    },
    put_scene({ id, title, duration, html, parts, position }, who) {
      const p = proj(); checkId(id, 'scene id'); num(duration, 0.1, 120, 'duration')
      if (typeof html !== 'string' || html.length < 20) throw new Error('html must be the full scene document.')
      const old = p.scenes.find(s => s.id === id)
      const scene = { id, title: String(title || id).slice(0, 60), duration, rev: (old?.rev || 0) + 1, parts: cleanParts(parts, duration) }
      store.writeScene(p.id, id, html)
      if (old && position === undefined) Object.assign(old, scene)
      else {
        p.scenes = p.scenes.filter(s => s.id !== id)
        p.scenes.splice(position ?? p.scenes.length, 0, scene)
      }
      log(who, 'scenes', `${old ? 'Rewrote' : 'Wrote'} ${id}`)
      for (const x of scene.parts) log(who, x.track, x.label)
      commit(p, id)
      return { ok: true, id, start: startOf(p, id), end: startOf(p, id) + duration, total: length(p), next: 'Check it with preview_frames.' }
    },
    read_scene: ({ id }) => { const p = proj(); return { ...find(p, id), html: store.readScene(p.id, id) } },
    edit_scene({ id, old_text, new_text }, who) {
      const p = proj(), s = find(p, id), html = store.readScene(p.id, id)
      const hits = old_text ? html.split(old_text).length - 1 : 0
      if (hits !== 1) throw new Error(`old_text must occur exactly once in ${id}; it occurs ${hits} times.`)
      store.writeScene(p.id, id, html.replace(old_text, () => new_text)); s.rev++
      log(who, 'scenes', `Edited ${id}`); commit(p, id)
      return { ok: true }
    },
    arrange_scenes({ scenes }, who) {
      const p = proj()
      if (scenes.length !== p.scenes.length || new Set(scenes.map(s => s.id)).size !== scenes.length) throw new Error('List every scene exactly once.')
      p.scenes = scenes.map(({ id, duration }) => {
        const s = find(p, id)
        if (duration !== undefined) { s.duration = num(duration, 0.1, 120, 'duration'); s.parts = s.parts.filter(x => x.start < duration).map(x => ({ ...x, end: Math.min(x.end, duration) })) }
        return s
      })
      log(who, 'scenes', 'Rearranged the scenes'); commit(p)
      return summary()
    },
    remove_scene({ id }, who) {
      const p = proj(); find(p, id)
      p.scenes = p.scenes.filter(s => s.id !== id)
      store.save(p); store.deleteScene(p.id, id); store.clearThumbs(p.id, id)
      log(who, 'scenes', `Removed ${id}`); changed()
      return { ok: true }
    },
    add_asset({ path: file }, who) {
      const name = assetName(String(file))
      if (!path.isAbsolute(file) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error('path must be the absolute path of an existing file on this computer.')
      fs.copyFileSync(file, store.dir(pid(), 'assets', name))
      log(who, isAudio(name) ? 'sound' : 'visuals', `Added ${name}`); changed()
      return { file: name, use: `assets/${name}` }
    },
    set_audio({ file }, who) {
      const p = proj()
      if (file && (!isAudio(file) || !store.assets(p.id).includes(file))) throw new Error(`"${file}" is not an audio asset of this project. Assets: ${store.assets(p.id).join(', ') || 'none'}.`)
      p.audio = file || null
      log(who, 'sound', file ? `Music: ${file}` : 'Removed the music'); commit(p)
      return { ok: true }
    },
    async preview_frames({ times }, who) {
      const p = proj()
      if (!p.scenes.length) throw new Error('There are no scenes yet.')
      if (!Array.isArray(times) || !times.length || times.length > 8) throw new Error('Give 1 to 8 times, in seconds.')
      log(who, 'review', `Checking ${times.map(t => `${(+t).toFixed(1)}s`).join(', ')}`); changed()
      return render.stills(ws, p, times.map(t => num(t, 0, length(p), 'time')))
    },
    export_video(_, who) {
      if (state.export?.status === 'running') throw new Error('An export is already running.')
      const p = proj()
      if (!p.scenes.length) throw new Error('There are no scenes to export.')
      const job = state.export = { status: 'running', done: 0, total: 1, project: p.id }
      abort = new AbortController()
      log(who, 'export', 'Export started'); changed()
      let last = 0
      render.exportVideo(ws, p, { signal: abort.signal, onProgress(done, total) { Object.assign(job, { done, total }); if (Date.now() - last > 250) { last = Date.now(); changed() } } })
        .then(r => { Object.assign(job, { status: 'done', file: r.name, ...(local ? { path: r.path } : {}), errors: r.errors }); log(who, 'export', `Saved ${r.name}`) },
          e => { Object.assign(job, { status: 'failed', error: e.message }); log(who, 'export', e.message) })
        .finally(changed)
      return { started: true, next: 'Call export_status until it is done.' }
    },
    export_status: () => state.export || { status: 'none' },
    cancel_export: () => { abort?.abort(); return { ok: true } },
  }
  return {
    ops, current: () => current,
    // Runs an action on a given project. Actions read the project before their first await.
    on(id, op, args, who) { const was = target; target = id; try { return ops[op](args, who) } finally { target = was } },
    state: () => ({ project: summary(), projects: store.list(), ...state }),
    upload(name, data, who) {
      const file = assetName(name)
      fs.writeFileSync(store.dir(current, 'assets', file), data)
      log(who, isAudio(file) ? 'sound' : 'visuals', `Added ${file}`)
      if (isAudio(file)) ops.set_audio({ file }, who); else changed()
      return { file }
    },
  }
}
