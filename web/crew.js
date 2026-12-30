// The film crew: named cursors that carry scenes and parts to the timeline.
// Every position is a pure function of time, so light trails are just earlier moments drawn again.
export const CREW = {
  script: '#b9a5ff', editor: '#ff7a63', visuals: '#e9a08f', text: '#f3e9dc', camera: '#8fb7ee', light: '#efc56a', sound: '#3fc1b0', review: '#7fe0a8',
}
const NAMES = { visuals: 'art', text: 'titulo', camera: 'kamera', light: 'ilaw', sound: 'tunog', review: 'direktor' }
const HOMES = { script: [.86, .2], editor: [.3, .56], visuals: [.1, .3], text: [.27, .2], camera: [.66, .18], light: [.17, .52], sound: [.7, .68], review: [.87, .6] }
const clamp = v => Math.min(1, Math.max(0, v)), lerp = (a, b, p) => a + (b - a) * p
const inOut = p => p < .5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2
const hash = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }

// Turns scenes into work: who carries what, from where, to where, and when. Times are in seconds.
export function plan(scenes, { stage, code, limit = 12, pace = 1 }) {
  const jobs = [], free = {}
  const book = (who, at, len, extra) => { // one cursor does one thing at a time
    const t0 = Math.max(at, free[who] || 0); free[who] = t0 + len + .1
    const j = { who, t0, t1: t0 + len, n: jobs.length, ...extra }; jobs.push(j); return j
  }
  let at = .35
  scenes.forEach((s, i) => {
    const spot = { on: stage, x: .3 + .4 * hash(i + 1), y: .34 + .3 * hash(i + 9), w: .46, tilt: (hash(i + 5) - .5) * .3 }
    const card = { ...s, card: true }
    const write = book('script', at, .5, { from: { on: code, x: .4, y: .5, w: .12 }, to: spot, item: card, scene: s, kind: 'write' })
    const cut = book('editor', write.t1 + .22, .42, { from: spot, to: { el: s.clip }, item: card, scene: s, kind: 'cut' })
    s.parts.forEach((x, k) => book(x.track, write.t1 + .1 + k * .13, .42, { from: { on: stage, x: .15 + .7 * hash(i * 7 + k + 2), y: .2 + .6 * hash(i * 5 + k + 3), w: 0 }, to: { el: x.clip }, item: x, scene: s, kind: 'part' }))
    book('review', cut.t1 + .1, .34, { from: { on: stage, x: .82, y: .75, w: 0 }, to: { el: s.thumb || s.clip }, scene: s, kind: 'check' })
    at = write.t0 + .85
  })
  const end = Math.max(...jobs.map(j => j.t1)), k = Math.min(pace, limit / end)
  for (const j of jobs) { j.t0 *= k; j.t1 *= k }
  return { jobs, end: end * k }
}

export class Crew {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.rects = new Map(); this.rings = []
    addEventListener('resize', () => { this.rects.clear(); if (this.active) this.size() })
  }
  size() { const d = Math.min(devicePixelRatio, 2); this.c.width = innerWidth * d; this.c.height = innerHeight * d; this.d = d }
  rect(el) { let r = this.rects.get(el); if (!r) { r = el.getBoundingClientRect(); this.rects.set(el, r) } return r }
  spot(a) { // centre, size and tilt in window pixels
    if (a.home) return { x: a.home[0] * innerWidth, y: a.home[1] * innerHeight, w: 0, h: 0, tilt: 0 }
    const r = this.rect(a.el || a.on)
    if (a.el) return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, tilt: 0 }
    return { x: r.x + r.width * a.x, y: r.y + r.height * a.y, w: r.width * a.w, h: r.height * a.w, tilt: a.tilt || 0 }
  }
  move(from, to, p, n, straight) {
    const a = this.spot(from), b = this.spot(to), e = straight ? p : inOut(p), dx = b.x - a.x, dy = b.y - a.y
    const bow = straight ? 0 : Math.sin(Math.PI * e) * (hash(n + 3) - .5) * .7
    return { x: a.x + dx * e - dy * bow, y: a.y + dy * e + dx * bow, w: lerp(a.w, b.w, e), h: lerp(a.h, b.h, e), tilt: lerp(a.tilt, b.tilt, e) }
  }
  at(who, t) {
    const js = this.by[who], home = { home: HOMES[who] }, i = js.findIndex(j => t < j.t1), j = js[i], idle = { x: Math.sin(t * 1.7 + who.length) * 7, y: Math.cos(t * 1.3 + who.length * 2) * 6 }
    let p
    if (!j) { const l = js.at(-1); p = l ? this.move(l.to, home, clamp((t - l.t1) / .6), l.n + 50) : this.spot(home) }
    else if (t >= j.t0) p = this.move(j.from, j.to, (t - j.t0) / (j.t1 - j.t0), j.n, j.straight)
    else { const l = js[i - 1], s = Math.max(l ? l.t1 : 0, j.t0 - .45); p = this.move(l ? l.to : home, j.from, clamp((t - s) / (j.t0 - s)), j.n + 90) }
    return { ...p, x: p.x + idle.x, y: p.y + idle.y }
  }
  ring(x, y, r, color, w = 3) { this.rings.push({ x, y, r, color, w, t: this.t }) }
  // Runs the jobs. Everything lands exactly once, even when it is stopped early.
  run({ jobs, end }, { all = false, onLand = () => {}, onTick = () => {}, tail = .7 } = {}) {
    this.stop(); this.size(); this.rects.clear(); this.rings = []; this.jobs = jobs; this.t = 0
    this.by = Object.fromEntries(Object.keys(CREW).map(w => [w, jobs.filter(j => j.who === w).sort((a, b) => a.t0 - b.t0)]))
    this.who = Object.keys(CREW).filter(w => all || this.by[w].length)
    const waiting = new Set(jobs), began = performance.now()
    return new Promise(done => {
      const finish = ok => { this.active = false; cancelAnimationFrame(this.raf); for (const j of waiting) onLand(j, true); waiting.clear(); this.g.clearRect(0, 0, this.c.width, this.c.height); this.cancel = null; done(ok) }
      this.active = true; this.cancel = () => finish(false)
      const step = () => {
        this.t = (performance.now() - began) / 1000
        for (const j of waiting) if (this.t >= j.t1) {
          waiting.delete(j); const p = this.spot(j.to)
          this.ring(p.x, p.y, j.kind === 'write' ? 260 : j.kind === 'check' ? 46 : 70, CREW[j.who], j.kind === 'write' ? 5 : 3)
          onLand(j, false)
          if (!this.active) return
        }
        onTick(this.t, end)
        if (!this.active) return
        this.draw(this.t, clamp((end + tail - this.t) / .35))
        if (this.t >= end + tail) finish(true); else this.raf = requestAnimationFrame(step)
      }
      step()
    })
  }
  // Cursors waiting for the show to start.
  idle() {
    this.stop(); this.size(); this.jobs = []; this.rings = []; this.by = Object.fromEntries(Object.keys(CREW).map(w => [w, []])); this.who = Object.keys(CREW); this.active = true
    const began = performance.now(), step = () => { this.t = (performance.now() - began) / 1000; this.draw(this.t, clamp(this.t * 3)); this.raf = requestAnimationFrame(step) }
    this.cancel = () => { cancelAnimationFrame(this.raf); this.active = false; this.cancel = null; this.g.clearRect(0, 0, this.c.width, this.c.height) }
    step()
  }
  stop() { this.cancel?.() }
  draw(t, alpha) {
    const g = this.g
    g.setTransform(this.d, 0, 0, this.d, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight)
    const cards = new Map()
    for (const j of this.jobs) if (j.item && t >= j.t0) cards.set(j.item, j)
    for (const [item, j] of cards) {
      if (t >= j.t1 && j.kind !== 'write') continue // it is on the timeline now
      this.item(item, this.move(j.from, j.to, clamp((t - j.t0) / (j.t1 - j.t0)), j.n), alpha, j.kind === 'cut' ? 1 : clamp((t - j.t0) / .12))
    }
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'butt'
    for (const w of this.who) {
      let b = this.at(w, t)
      for (let k = 1; k <= 20; k++) {
        const a = this.at(w, Math.max(0, t - k * .011)), far = Math.hypot(a.x - b.x, a.y - b.y)
        if (far > 1.5) { g.globalAlpha = alpha * (1 - k / 21) ** 1.6 * .75; g.strokeStyle = CREW[w]; g.lineWidth = 9 * (1 - k / 22); g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(a.x, a.y); g.stroke() }
        b = a
      }
    }
    this.rings = this.rings.filter(r => t - r.t < .6)
    for (const r of this.rings) { const p = clamp((t - r.t) / .6), e = 1 - (1 - p) ** 3; g.globalAlpha = alpha * (1 - p); g.strokeStyle = r.color; g.lineWidth = r.w * (1 - p) + .5; g.shadowColor = r.color; g.shadowBlur = 18; g.beginPath(); g.arc(r.x, r.y, r.r * e, 0, 7); g.stroke() }
    g.shadowBlur = 0; g.globalCompositeOperation = 'source-over'; g.globalAlpha = alpha
    g.font = '600 12px system-ui,sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'
    for (const w of this.who) {
      const { x, y } = this.at(w, t), name = NAMES[w] || w, len = g.measureText(name).width, lx = Math.min(x + 13, innerWidth - len - 18), ly = y + 40 > innerHeight ? y - 24 : y + 15
      g.fillStyle = CREW[w]; g.strokeStyle = '#141118'; g.lineWidth = 1.5
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 4.500, y + 17); g.lineTo(x + 8.500, y + 10.500); g.lineTo(x + 16, y + 9); g.closePath(); g.fill(); g.stroke()
      g.beginPath(); g.roundRect(lx, ly, len + 14, 21, 6); g.fill(); g.fillStyle = '#1a1420'; g.fillText(name, lx + 7, ly + 11)
    }
    g.globalAlpha = 1
  }
  item(item, p, alpha, inn) {
    const g = this.g, w = Math.max(p.w, item.card ? 40 : 70), h = Math.max(p.h, 24)
    g.save(); g.globalAlpha = alpha * inn; g.translate(p.x, p.y); g.rotate(p.tilt)
    g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, Math.min(8, h / 4)); g.fillStyle = item.card ? '#443a52' : CREW[item.track]; g.shadowColor = '#0009'; g.shadowBlur = 22; g.shadowOffsetY = 8; g.fill(); g.shadowColor = 'transparent'; g.clip()
    if (item.card && item.img?.naturalWidth) { const k = Math.max(w / item.img.naturalWidth, h / item.img.naturalHeight), iw = item.img.naturalWidth * k, ih = item.img.naturalHeight * k; g.drawImage(item.img, -iw / 2, -ih / 2, iw, ih) }
    else { g.fillStyle = item.card ? '#f3e9dc' : '#1a1420'; g.font = '500 12px system-ui,sans-serif'; g.textBaseline = 'middle'; g.fillText(item.label || item.title, -w / 2 + 8, 0) }
    g.restore()
  }
}
