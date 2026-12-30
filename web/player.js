// Stacks the scenes and shows the right one for a given time. Used by the editor and by export.
export class Player {
  constructor(stage, { onError = () => {} } = {}) {
    this.stage = stage; this.onError = onError
    this.scenes = new Map(); this.list = []; this.n = 0; this.waiting = new Map(); this.current = null
    addEventListener('message', e => {
      if (!e.data?.eksena) return
      const s = [...this.scenes.values()].find(s => s.el.contentWindow === e.source)
      if (!s) return
      if (e.data.type === 'ready') s.ready()
      if (e.data.type === 'done') { this.waiting.get(e.data.n)?.(); this.waiting.delete(e.data.n) }
      if (e.data.type === 'error') this.onError(s.id, e.data.message)
    })
  }
  // Only scenes that changed are reloaded. Returns when they can be drawn.
  setProject(p) {
    const keep = new Set()
    let t = 0
    this.list = p.scenes.map(s => { const x = { id: s.id, start: t, end: t += s.duration, rev: s.rev, key: `${p.key}/${p.id}/${s.id}/${s.rev}/${p.width}x${p.height}` }; keep.add(x.key); return x })
    this.duration = t
    Object.assign(this.stage.style, { width: `${p.width}px`, height: `${p.height}px` })
    for (const [key, s] of this.scenes) if (!keep.has(key)) { s.el.remove(); this.scenes.delete(key) }
    for (const { key, id, rev } of this.list) {
      if (this.scenes.has(key)) continue
      const el = document.createElement('iframe')
      el.setAttribute('sandbox', 'allow-scripts'); el.tabIndex = -1; el.title = `Scene ${id}`
      Object.assign(el.style, { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, visibility: 'hidden', pointerEvents: 'none' })
      const s = { id, el }
      s.loaded = new Promise(r => { s.ready = r; setTimeout(r, 15000) })
      el.src = `/p/${p.key}/${p.id}/${id}.scene?w=${p.width}&h=${p.height}&v=${rev}`
      this.scenes.set(key, s); this.stage.append(el)
    }
    this.current = null
    return Promise.all([...this.scenes.values()].map(s => s.loaded))
  }
  at(t) { return this.list.find(s => t < s.end - 1e-6) || this.list.at(-1) }
  async seek(t) {
    const x = this.at(t)
    if (!x) return
    const s = this.scenes.get(x.key), n = ++this.n
    await s.loaded
    if (!s.el.isConnected) return
    await new Promise(r => {
      const timer = setTimeout(() => { this.waiting.delete(n); r() }, 5000)
      this.waiting.set(n, () => { clearTimeout(timer); r() })
      s.el.contentWindow.postMessage({ type: 'seek', t: Math.max(0, Math.min(t, x.end) - x.start), n }, '*')
    })
    if (n < (this.shown || 0)) return // a later seek already finished
    this.shown = n
    if (this.current !== s) { // swap only once the new picture is drawn, so cuts never flash
      s.el.style.visibility = 'visible'
      for (const o of this.scenes.values()) if (o !== s) o.el.style.visibility = 'hidden'
      this.current = s
    }
  }
}
