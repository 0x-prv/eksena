// The film crew: named cursors that fly the video together, piece by piece.
// Every position is a pure function of time, so trails and motion blur are just earlier moments drawn again.
export const CREW = {
  script: '#b9a5ff', editor: '#ff7a63', visuals: '#e9a08f', text: '#f3e9dc', camera: '#8fb7ee', light: '#efc56a', sound: '#3fc1b0', review: '#7fe0a8',
}
const ROLES = Object.keys(CREW), HELPERS = 4
const NAMES = { visuals: 'art', text: 'titulo', camera: 'kamera', light: 'ilaw', sound: 'tunog', review: 'direktor' }
const HOMES = { script: [.86, .2], editor: [.3, .56], visuals: [.1, .3], text: [.27, .2], camera: [.66, .18], light: [.17, .52], sound: [.7, .68], review: [.87, .6] }
const SCENE = '#6a5a86', NEON = ['#ffc14d', '#ff6a50', '#fff0dc', '#4fd6c4']
const clamp = v => Math.min(1, Math.max(0, v)), lerp = (a, b, p) => a + (b - a) * p
const inOut = p => p < .5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2
const out = p => 1 - (1 - p) ** 3, back = p => 1 + 2.1 * (p - 1) ** 3 + 1.1 * (p - 1) ** 2
const hash = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }

// How a scene is cut into pieces on the stage: [left, top, right, bottom].
const CUTS = [
  [[0, 0, .5, 1], [.5, 0, 1, 1]],
  [[0, 0, .36, 1], [.36, 0, .72, 1], [.72, 0, 1, 1]],
  [[0, 0, .5, .5], [.5, 0, 1, 1], [0, .5, .5, 1]],
  [[0, 0, .3, 1], [.3, 0, .66, 1], [.66, 0, 1, 1]],
  [[0, 0, .5, .46], [.5, 0, 1, .46], [0, .46, .5, 1], [.5, .46, 1, 1]],
]

// Turns scenes into work: who carries what, from where, to where, and when. Times are in seconds.
// The full show builds the video, lifts clips to adjust them, then gathers the crew for the finish.
export function plan(scenes, { stage, code, full = false }) {
  const jobs = [], sets = [], cast = Object.fromEntries(ROLES.map(r => [r, [0]])), n = scenes.length
  const book = (role, t0, len, extra) => { // one cursor does one thing at a time; helpers join when everyone is busy
    const team = cast[role]; let i = team.findIndex(f => f <= t0)
    if (i < 0) i = team.length <= HELPERS ? team.push(0) - 1 : team.indexOf(Math.min(...team))
    t0 = Math.max(t0, team[i]); team[i] = t0 + len + .12
    const j = { role, who: i ? `${role}+${i}` : role, t0, t1: t0 + len, n: jobs.length, ...extra }; jobs.push(j); return j
  }
  const assemble = (scene, at, seed) => {
    const cut = CUTS[seed % CUTS.length], set = { scene, t0: at }
    set.jobs = cut.map((c, k) => {
      const h = hash(seed * 9 + k), side = Math.floor(hash(seed * 5 + k * 3) * 4), w = c[2] - c[0], hh = c[3] - c[1]
      const from = side === 0 ? [-.08, .2 + h * .5] : side === 1 ? [1.06, .25 + h * .5] : side === 2 ? [.25 + h * .5, 1.12] : [.2 + h * .6, -.2]
      return book(['camera', 'script', 'light', 'visuals', 'text', 'review'][(seed + k * 2) % 6], at + k * .075, .38, {
        kind: 'strip', set, cut: c, scene, grip: [.28, .34], ease: back,
        from: { win: from, on: stage, w: w * .7, h: hh * .7, tilt: (h - .5) * 1.1 }, to: { on: stage, x: (c[0] + c[2]) / 2, y: (c[1] + c[3]) / 2, w, h: hh },
      })
    })
    set.done = Math.max(...set.jobs.map(j => j.t1)); sets.push(set); return set
  }
  const near = (i, k) => ({ on: stage, x: .12 + .76 * hash(i * 7 + k + 2), y: .3 + .6 * hash(i * 5 + k + 3), w: 0, h: 0, tilt: (hash(i + k * 3) - .5) * .8 })
  const gap = full ? Math.min(.75, Math.max(.34, 3.6 / n)) : .8
  scenes.forEach((s, i) => {
    const at = .25 + i * gap; assemble(s, at, i)
    const cut = book('editor', at + .2, .34, { kind: 'cut', scene: s, item: { label: s.title, color: SCENE, img: s.img }, from: near(i, 40), to: { el: s.clip } })
    const each = Math.min(.09, gap * 1.4 / Math.max(1, s.parts.length))
    s.parts.forEach((x, k) => book(x.track, at + .28 + k * each, .36, { kind: 'part', scene: s, item: { label: x.label, color: CREW[x.track] }, part: x, from: near(i, k), to: { el: x.clip } }))
    book('review', cut.t1 + .06, .28, { kind: 'check', scene: s, from: { on: stage, x: .82, y: .75 }, to: { el: s.thumb || s.clip } })
  })
  let end = Math.max(...jobs.map(j => j.t1)), gather = Infinity
  if (full) {
    const start = .25 + n * gap + .15, rounds = Math.min(9, Math.max(6, n + 3)), step = .5
    const clips = scenes.flatMap(s => [{ el: s.clip, role: 'editor', scene: s, item: { label: s.title, color: SCENE, img: s.img } }, ...s.parts.map(x => ({ el: x.clip, role: x.track, scene: s, item: { label: x.label, color: CREW[x.track] } }))])
    const taken = new Map(jobs.filter(j => j.item).map(j => [j.to.el, j.t1 + .1])), many = Math.min(9, Math.max(3, Math.round(clips.length / 2.5)))
    for (let r = 0; r < rounds; r++) {
      const at = start + r * step
      assemble(scenes[(r * Math.max(1, Math.floor(n / 2) + (n % 2 ? 0 : 1)) + n - 1) % n], at, n + r)
      for (let k = 0; k < many; k++) {
        const c = clips[Math.floor(hash(r * 13 + k * 7 + 1) * clips.length)], t0 = at + k * step / many
        if ((taken.get(c.el) || 0) > t0) continue
        const h = hash(r * 3 + k), j = book(c.role, t0, .5 + h * .25, { kind: 'lift', scene: c.scene, item: c.item, from: { el: c.el }, to: { el: c.el }, lift: [(h - .5) * 150, -26 - 90 * hash(r + k * 11), (h - .5) * .5] })
        taken.set(c.el, j.t1 + .1)
      }
      for (const [k, role] of ['sound', 'review', 'script', 'camera'].entries()) { // a look around the room
        const a = hash(r * 4 + k), b = hash(r * 6 + k + 5), to = k === 2 ? { on: code, x: .2 + a * .6, y: .1 + b * .5 } : { win: [.08 + a * .84, .16 + b * .76] }
        book(role, at + .05 + k * .1, .36, { kind: 'look', from: { win: [.08 + b * .84, .2 + a * .7] }, to })
      }
    }
    gather = Math.max(start + rounds * step, ...sets.map(s => s.done + .15)); end = Math.max(gather + .75, ...jobs.map(j => j.t1))
  }
  const neon = []
  for (let t = full ? .55 : .3, i = 0; t < Math.min(gather, end) - .2; t += full ? 1.05 : 1.6, i++) neon.push({ t0: t, len: 1.15, shape: i % 4, color: NEON[i % 4], drift: hash(i + 2) - .5 })
  return { jobs, sets, neon, end, gather, stage, scenes }
}

export class Crew {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.rects = new Map(); this.rings = []; this.dust = []
    addEventListener('resize', () => { this.rects.clear(); if (this.active) this.size() })
  }
  size() { const d = Math.min(devicePixelRatio, 1.5); this.c.width = innerWidth * d; this.c.height = innerHeight * d; this.d = d }
  rect(el) { let r = this.rects.get(el); if (!r) { r = el.getBoundingClientRect(); this.rects.set(el, r) } return r }
  spot(a) { // centre, size and tilt in window pixels
    const r = a.el || a.on ? this.rect(a.el || a.on) : null
    if (a.el) return { x: r.x + r.width / 2, y: Math.min(r.y + r.height / 2, innerHeight - 20), w: r.width, h: r.height, tilt: 0 }
    const size = { w: r ? r.width * (a.w || 0) : 0, h: r ? r.height * (a.h || 0) : 0, tilt: a.tilt || 0 }
    return a.win ? { x: a.win[0] * innerWidth, y: a.win[1] * innerHeight, ...size } : { x: r.x + r.width * a.x, y: r.y + r.height * a.y, ...size }
  }
  move(from, to, p, n, j) {
    const a = this.spot(from), b = this.spot(to), e = j?.straight ? p : (j?.ease || inOut)(p), dx = b.x - a.x, dy = b.y - a.y
    const s = Math.sin(Math.PI * clamp(p)), bow = j?.straight ? 0 : s * (hash(n + 3) - .5) * .7, l = j?.lift
    return { x: a.x + dx * e - dy * bow + (l ? l[0] * s : 0), y: a.y + dy * e + dx * bow + (l ? l[1] * s : 0), w: lerp(a.w, b.w, e), h: lerp(a.h, b.h, e), tilt: lerp(a.tilt, b.tilt, e) + (l ? l[2] * s : 0) }
  }
  along(j, t) { return this.move(j.from, j.to, clamp((t - j.t0) / (j.t1 - j.t0)), j.n, j) }
  // Where a cursor is. The one it helps is where a helper starts.
  at(c, t) {
    const js = c.jobs, home = { win: HOMES[c.role] }, seed = c.seed, d = { x: Math.sin(t * 1.7 + seed) * 7, y: Math.cos(t * 1.3 + seed * 2) * 6 }
    let p
    if (this.roam) { // at work, before there is anything to carry
      const len = .9 + hash(seed) * .9, k = Math.floor(t / len + hash(seed + 1)), f = t / len + hash(seed + 1) - k
      const way = k => { const a = hash(seed * 3 + k), b = hash(seed * 7 + k * 2); return k < 1 ? home : { win: [clamp(HOMES[c.role][0] + (a - .5) * .5), Math.min(.92, Math.max(.1, HOMES[c.role][1] + (b - .5) * .6))] } }
      p = this.move(way(k - 1), way(k), clamp(f / .4), seed + k)
    } else {
      const i = js.findIndex(j => t < j.t1), j = js[i], grip = (j, p) => j.grip ? { ...p, x: p.x + p.w * j.grip[0], y: p.y + p.h * j.grip[1] } : p
      if (!js.length) p = this.spot(home)
      else if (!j) p = grip(js.at(-1), this.spot(js.at(-1).to))
      else if (t >= j.t0) p = grip(j, this.along(j, t))
      else {
        const l = js[i - 1], s = Math.max(l ? l.t1 : 0, j.t0 - .4), a = l ? grip(l, this.spot(l.to)) : this.spot(home), b = grip(j, this.spot(j.from))
        p = this.move({ win: [a.x / innerWidth, a.y / innerHeight] }, { win: [b.x / innerWidth, b.y / innerHeight] }, clamp((t - s) / (j.t0 - s)), j.n + 90)
      }
    }
    if (t > this.gather) { // everyone spirals into one bundle under the stage
      const g = clamp((t - this.gather) / (this.end - this.gather)), e = inOut(clamp(g * 1.5)), r = this.rect(this.stage), a = seed * 2.4 + g * 9, far = (1 - g) * 150 + 26 * hash(seed)
      p = { x: lerp(p.x, r.x + r.width / 2 + Math.cos(a) * far, e), y: lerp(p.y, r.y + r.height * .82 + Math.sin(a) * far * .7, e) }
    }
    return { x: p.x + d.x, y: p.y + d.y }
  }
  ring(x, y, r, color, w = 2) { this.rings.push({ x, y, r, color, w, t: this.t }) }
  puff(x, y, color) { for (let i = 0; i < 6; i++) this.dust.push({ x, y, a: Math.random() * 6.3, v: 30 + Math.random() * 90, color, t: this.t }) }
  cursors(jobs) {
    const names = new Set([...ROLES, ...jobs.map(j => j.who)])
    this.team = [...names].map((who, i) => { const role = who.split('+')[0], js = jobs.filter(j => j.who === who).sort((a, b) => a.t0 - b.t0); return { who, role, mini: who !== role, jobs: js, seed: i + 1, from: who === role ? 0 : js[0].t0 - .4 } })
  }
  reset() { this.stop(); this.size(); this.rects.clear(); this.rings = []; this.dust = []; this.jobs = []; this.sets = []; this.neon = []; this.gather = this.end = Infinity; this.roam = false; this.head = null; this.t = 0 }
  loop(step) { // step returns false when it is over
    const began = performance.now(); let last = 0, pace = 16; const mine = this.turn = {}; this.active = true
    const tick = () => {
      if (this.turn !== mine) return // a newer show has started, or this one was stopped
      this.t = (performance.now() - began) / 1000; pace += (Math.min(200, (this.t - last) * 1000) - pace) * .08; last = this.t
      this.light = pace > 30 // a slow computer gets less blur instead of a jerky show
      if (step(this.t) !== false && this.turn === mine) this.raf = requestAnimationFrame(tick)
    }
    tick()
  }
  clear() { cancelAnimationFrame(this.raf); this.turn = null; this.active = false; this.cancel = null; this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.clearRect(0, 0, this.c.width, this.c.height) }
  // Runs a plan. Everything lands exactly once, even when it is stopped early.
  run(plan, { all = false, head = null, onStart = () => {}, onLand = () => {}, onStage = () => {}, onTick = () => {}, tail = .5 } = {}) {
    this.reset(); Object.assign(this, plan, { head }); if (plan.gather < Infinity) tail = 0
    this.cursors(plan.jobs); if (!all) this.team = this.team.filter(c => c.jobs.length)
    const waiting = new Set(plan.jobs), idle = new Set(plan.jobs), stages = new Set(plan.sets)
    return new Promise(done => {
      const finish = ok => { this.clear(); for (const j of waiting) onLand(j, true); waiting.clear(); done(ok) }
      this.cancel = () => finish(false)
      this.loop(t => {
        for (const j of idle) if (t >= j.t0) { idle.delete(j); onStart(j); if (j.kind !== 'sound') { const p = this.at(this.team.find(c => c.who === j.who), t); this.ring(p.x, p.y, 20, '#f3e9dc') } }
        for (const j of waiting) if (t >= j.t1) {
          waiting.delete(j)
          if (j.kind !== 'strip' && j.kind !== 'sound') { const p = this.spot(j.to); this.ring(p.x, p.y, j.kind === 'cut' ? 96 : 34, CREW[j.role]); if (j.item) this.puff(p.x, p.y, CREW[j.role]) }
          onLand(j, false); if (!this.active) return false
        }
        for (const s of stages) if (t >= s.done) { stages.delete(s); onStage(s) }
        onTick(t, plan.end); if (!this.active) return false
        this.draw(t, clamp((plan.end + tail - t) / .3 + (tail ? 0 : 1)))
        if (t >= plan.end + tail) { finish(true); return false }
      })
    })
  }
  // Cursors on their own: waiting for the show to start, or busy while Claude writes.
  idle(busy = false) { this.reset(); this.cursors([]); this.roam = busy; this.cancel = () => this.clear(); this.loop(t => this.draw(t, clamp(t * 3))) }
  // The finish: light bursts out from the middle, over the finished video.
  burst() {
    this.reset(); this.cancel = () => this.clear()
    const g = this.g, rays = Array.from({ length: 90 }, (_, i) => ({ a: i / 90 * 6.283 + hash(i) * .09, v: .35 + hash(i + 9) * .9, w: 1.5 + hash(i + 4) * 3, c: [...NEON, '#b9a5ff'][i % 5] })), R = Math.hypot(innerWidth, innerHeight) / 2
    this.loop(t => {
      const p = t / .8; if (p >= 1) { this.clear(); return false }
      g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'
      for (const r of rays) { const a = out(clamp(p * 1.1)) * R * r.v, b = out(clamp(p * 1.1 - .16)) * R * r.v; g.globalAlpha = (1 - p) ** 1.3; g.strokeStyle = r.c; g.lineWidth = r.w * (1 - p * .6); g.beginPath(); g.moveTo(innerWidth / 2 + Math.cos(r.a) * b, innerHeight / 2 + Math.sin(r.a) * b); g.lineTo(innerWidth / 2 + Math.cos(r.a) * a, innerHeight / 2 + Math.sin(r.a) * a); g.stroke() }
      this.glow({ shape: 0, color: NEON[0] }, innerWidth / 2, innerHeight / 2, out(p) * R * 1.1, (1 - p) * .9, 0)
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1
    })
  }
  stop() { this.cancel?.() }

  // ---- drawing ----
  draw(t, alpha) {
    const g = this.g
    g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); g.lineCap = g.lineJoin = 'round'
    for (const s of this.sets) if (t >= s.t0 && t < s.done + .3) this.pieces(s, t, alpha)
    if (t > this.gather) this.whirl(t)
    for (const j of this.jobs) if (j.item && t >= j.t0 && t < j.t1) this.blur(t => this.along(j, t), t, p => this.clip(j.item, p), alpha * clamp((t - j.t0) / .08))
    g.globalCompositeOperation = 'lighter'
    for (const n of this.neon) if (t >= n.t0 && t < n.t0 + n.len) {
      const p = (t - n.t0) / n.len, r = this.rect(this.stage)
      this.glow(n, r.x + r.width / 2 + n.drift * innerWidth * .3 * p, r.y + r.height * (.5 + .25 * p), innerHeight * (.1 + .72 * out(p)), alpha * Math.min(1, p * 8) * (1 - p) ** .8, n.drift * p)
    }
    const team = this.team.filter(c => t >= c.from)
    for (const c of team) this.trail(c, t, alpha)
    g.lineCap = 'round'
    if (this.head) { const r = this.head.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height * .5; g.globalAlpha = alpha * .35; g.strokeStyle = '#f3e9dc'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, r.height * (.42 + .05 * Math.sin(t * 5)), 0, 7); g.stroke() }
    this.rings = this.rings.filter(r => t - r.t < .45)
    for (const r of this.rings) { const p = (t - r.t) / .45; g.globalAlpha = alpha * (1 - p) * .9; g.strokeStyle = r.color; g.lineWidth = r.w; g.beginPath(); g.arc(r.x, r.y, r.r * out(p), 0, 7); g.stroke() }
    this.dust = this.dust.filter(d => t - d.t < .7)
    for (const d of this.dust) { const p = (t - d.t) / .7, r = out(p) * d.v; g.globalAlpha = alpha * (1 - p); g.fillStyle = d.color; g.fillRect(d.x + Math.cos(d.a) * r, d.y + Math.sin(d.a) * r + p * p * 24, 2.4, 2.4) }
    g.globalCompositeOperation = 'source-over'
    g.font = '600 12px system-ui,sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'
    for (const c of team) this.blur(t => this.at(c, t), t, p => this.cursor(c, p), alpha * clamp((t - c.from) / .15), 10)
    g.globalAlpha = 1
  }
  // Draws a thing at a few moments of the last 1/50 second, like a camera shutter.
  blur(where, t, paint, alpha, most = 16) {
    const g = this.g, now = where(t), was = where(Math.max(0, t - .02)), n = Math.min(this.light ? 4 : most, Math.max(1, Math.ceil(Math.hypot(now.x - was.x, now.y - was.y) / 5)))
    const each = 1 - (1 - .97) ** (1 / n)
    for (let i = n - 1; i >= 0; i--) { g.save(); g.globalAlpha = alpha * (n === 1 ? 1 : each); paint(i ? where(Math.max(0, t - .02 * i / n)) : now); g.restore() }
  }
  pieces(s, t, alpha) {
    const img = s.scene.img, ok = img?.naturalWidth, g = this.g, gone = 1 - clamp((t - s.done - .16) / .14)
    for (const j of s.jobs) if (t >= j.t0) this.blur(t => this.along(j, t), t, p => {
      g.translate(p.x, p.y); g.rotate(p.tilt)
      if (ok) g.drawImage(img, j.cut[0] * img.naturalWidth, j.cut[1] * img.naturalHeight, (j.cut[2] - j.cut[0]) * img.naturalWidth, (j.cut[3] - j.cut[1]) * img.naturalHeight, -p.w / 2, -p.h / 2, p.w, p.h)
      else { g.fillStyle = SCENE; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h) }
      const flash = 1 - clamp(Math.abs(t - j.t1) / .12); if (flash) { g.fillStyle = `rgba(255,244,225,${flash * .22})`; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h) }
      g.strokeStyle = `rgba(255,248,238,${t >= j.t1 ? .9 : .45})`; g.lineWidth = 1.5; g.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h)
    }, alpha * gone)
  }
  whirl(t) { // the whole video rushes past once
    const g = this.g, r = this.rect(this.stage), p = clamp((t - this.gather) / (this.end - this.gather)), at = p * Math.min(4, this.scenes.length), i = Math.min(this.scenes.length - 1, Math.floor(at)), img = this.scenes[this.scenes.length - 1 - i].img
    if (!img?.naturalWidth) return
    g.save(); g.beginPath(); g.rect(r.x, r.y, r.width, r.height); g.clip(); g.translate(r.x + r.width / 2, r.y + r.height / 2)
    for (let k = 0; k < 7; k++) { const z = 1 + k * .05 * (1 + p) + p * .2; g.save(); g.globalAlpha = clamp(p * 6) * (k ? .22 : .9); g.rotate(k * .012); g.scale(z, z); g.drawImage(img, -r.width / 2, -r.height / 2, r.width, r.height); g.restore() }
    g.restore()
  }
  clip(item, p) {
    const g = this.g, w = Math.max(p.w, 64), h = Math.max(p.h, 20)
    g.translate(p.x, p.y); g.rotate(p.tilt); g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 4); g.fillStyle = item.color; g.fill(); g.clip()
    let x = -w / 2 + 7
    if (item.img?.naturalWidth) { const iw = Math.min(w * .5, h * item.img.naturalWidth / item.img.naturalHeight); g.drawImage(item.img, -w / 2, -h / 2, iw, h); x += iw }
    g.fillStyle = item.img ? '#f3e9dc' : '#1a1420'; g.font = '500 12px system-ui,sans-serif'; g.textBaseline = 'middle'; g.fillText(item.label, x, 1)
  }
  trail(c, t, alpha) { // a ribbon of light, thick at the cursor and thin at the end
    const g = this.g, N = c.mini ? 14 : 20, pts = []
    for (let k = 0; k <= N; k++) pts.push(this.at(c, Math.max(0, t - k * .014)))
    if (Math.hypot(pts[0].x - pts[N].x, pts[0].y - pts[N].y) < 26) return
    for (let k = 1; k < N; k++) {
      const a = pts[k - 1], b = pts[k], d = pts[k + 1], f = 1 - k / N; if (Math.hypot(a.x - d.x, a.y - d.y) < 1) continue
      g.beginPath(); g.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2); g.quadraticCurveTo(b.x, b.y, (b.x + d.x) / 2, (b.y + d.y) / 2)
      const w = (c.mini ? 4 : 8) * f; g.lineCap = 'butt'; g.strokeStyle = CREW[c.role]; g.globalAlpha = alpha * f * .22; g.lineWidth = w * 2.6; g.stroke(); g.globalAlpha = alpha * f * .8; g.lineWidth = w; g.stroke()
    }
  }
  cursor(c, p) {
    const g = this.g, name = NAMES[c.role] || c.role, len = g.measureText(name).width
    g.translate(Math.min(p.x, innerWidth - 20), Math.min(p.y, innerHeight - 14)); if (c.mini) g.scale(.72, .72)
    g.fillStyle = CREW[c.role]; g.strokeStyle = '#141118'; g.lineWidth = 1.5
    g.beginPath(); g.moveTo(0, 0); g.lineTo(4.5, 17); g.lineTo(8.5, 10.5); g.lineTo(16, 9); g.closePath(); g.fill(); g.stroke()
    const lx = p.x + len + 30 > innerWidth ? -len - 8 : 13, ly = p.y + 40 > innerHeight ? -24 : 15
    g.beginPath(); g.roundRect(lx, ly, len + 14, 21, 6); g.fill(); g.fillStyle = '#1a1420'; g.fillText(name, lx + 7, ly + 11)
  }
  // Big outlines of light: a spotlight ring, a play sign, a film frame, and the three bars of the logo.
  glow({ shape, color }, x, y, r, alpha, turn) {
    if (alpha <= 0) return
    const g = this.g, path = new Path2D()
    if (shape === 0) path.arc(0, 0, r, 0, 7)
    if (shape === 1) { path.moveTo(-r * .55, -r * .8); path.lineTo(r * .9, 0); path.lineTo(-r * .55, r * .8); path.closePath() }
    if (shape === 2) { path.roundRect(-r * 1.25, -r * .7, r * 2.5, r * 1.4, r * .1); path.moveTo(-r * 1.25, -r * .42); path.lineTo(r * 1.25, -r * .42); path.moveTo(-r * 1.25, r * .42); path.lineTo(r * 1.25, r * .42) }
    if (shape === 3) [-.1, .22, -.1].forEach((o, i) => path.roundRect(r * (o - .8), r * (i * .6 - .82), r * 1.5, r * .44, r * .13))
    g.save(); g.translate(x, y); g.rotate(turn); g.lineJoin = 'round'
    for (const [w, a, c] of [[60, .025, color], [46, .035, color], [34, .05, color], [24, .07, color], [16, .12, color], [10, .28, color], [6, .5, color], [3, 1, '#fffaf0']]) { g.globalAlpha = alpha * a; g.strokeStyle = c; g.lineWidth = w; g.stroke(path) }
    g.restore()
  }
}
