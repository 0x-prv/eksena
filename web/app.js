import { Player } from './player.js'
import { CREW, Crew, plan } from './crew.js'
const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const TRACKS = ['visuals', 'text', 'camera', 'light']
const PLAY = '<svg viewBox="0 0 16 16"><path d="M4 2.500v11l9-5.500z"/></svg>', PAUSE = '<svg viewBox="0 0 16 16"><path d="M3 2.500h3.500v11H3zM9.500 2.500H13v11H9.500z"/></svg>'
const call = (op, args) => post(`call/${op}`, args)
async function post(where, args = {}) {
  const r = await fetch(`/api/${where}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-eksena-client': 'you' }, body: JSON.stringify(args) })
  if (r.status === 401) location.reload()
  const j = await r.json()
  if (!r.ok) { warn(j.error); throw new Error(j.error) }
  return j
}
let S = null, t = 0, playing = false, base = 0, began = 0, busy = false, focusN = 0, seen = null, mode = 'edit', codeKey = '', warnTimer
const audio = new Audio()
const problems = new Map()
const player = new Player($('stage'), { onError: (id, m) => { problems.set(id, m); showProblem() } })
function warn(m) { $('problem').textContent = m; $('problem').hidden = false; clearTimeout(warnTimer); warnTimer = setTimeout(showProblem, 6000) }
function showProblem() { const [p] = problems; $('problem').hidden = !p; if (p) $('problem').textContent = `Scene "${p[0]}" has an error: ${p[1]}. Ask Claude to fix it.` }

// ---- time ----
const total = () => S?.project.duration || 0
function paint() {
  $('head').style.left = `${total() ? t / total() * 100 : 0}%`
  $('clock').textContent = `${t.toFixed(2)} / ${total().toFixed(2)} s`
  const now = player.at(t)?.id
  for (const c of document.querySelectorAll('.scene,.thumb')) c.classList.toggle('now', c.dataset.id === now)
  if (mode !== 'replay') showCode(now)
}
async function draw() { if (busy) { busy = 'again'; return } busy = true; await player.seek(t); const again = busy === 'again'; busy = false; if (again) draw() }
function go(to) { t = Math.max(0, Math.min(total(), to)); base = t; began = performance.now(); if (S.project.audio) audio.currentTime = Math.min(t, audio.duration || t); paint(); draw() }
function play(on) {
  if (on && !total()) return
  playing = on; $('play').innerHTML = on ? PAUSE : PLAY; $('play').ariaLabel = on ? 'Pause' : 'Play'
  if (!on) return audio.pause()
  go(t >= total() - .02 ? 0 : t)
  if (S.project.audio) audio.play().catch(() => {})
  requestAnimationFrame(tick)
}
function tick() {
  if (!playing) return
  t = base + (performance.now() - began) / 1000
  if (S.project.audio && !audio.paused && Math.abs(audio.currentTime - t) > .12 && !audio.seeking) audio.currentTime = t
  if (t >= total()) { t = total(); play(false) }
  paint(); draw()
  if (playing) requestAnimationFrame(tick)
}

// ---- panels ----
function showActivity(log = S.log) {
  const box = $('activity'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 40
  box.replaceChildren(...(log.length ? log.map(l => {
    const row = el('div', { className: 'entry' }, el('b', { textContent: l.track }), el('span', { textContent: l.text }))
    row.style.setProperty('--c', `var(--${l.track})`); return row
  }) : [el('p', { className: 'hint', textContent: 'Each step shows up here as Claude works.' })]))
  if (low) box.scrollTop = box.scrollHeight
}
// Shows code in colour. Built from text nodes, so nothing in it can run.
const WORDS = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(const|let|var|for|if|else|return|function|new|import|from|export|of|in|await|async)\b|(<\/?[a-z][\w-]*|\/?>)|(#[0-9a-f]{3,8}\b|\b\d*\.?\d+(?:px|%|s|em|deg)?\b)/gi
function code(text, caret) {
  const out = []; let at = 0
  for (const m of text.matchAll(WORDS)) { if (m.index > at) out.push(text.slice(at, m.index)); out.push(el('span', { className: ['', 'c1', 'c2', 'c3', 'c4', 'c5'][m.findIndex((x, i) => i && x)], textContent: m[0] })); at = m.index + m[0].length }
  out.push(text.slice(at)); if (caret) out.push(el('span', { className: 'caret' }))
  $('codetext').replaceChildren(...out)
}
async function showCode(id) {
  if (typing) return
  const s = S.project.scenes.find(s => s.id === id), key = s ? `${S.project.id}/${id}/${s.rev}` : ''
  if (key === codeKey) return
  codeKey = key; $('codename').textContent = s ? `Code: ${id}.html` : 'Code'
  if (!s) { $('codetext').textContent = ''; return }
  const { html } = await call('read_scene', { id })
  if (codeKey === key) { html.length < 60000 ? code(html) : ($('codetext').textContent = html); $('codetext').scrollTop = 0 }
}
function showAssets() {
  const p = S.project, pick = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => upload(pick.files) })
  $('assets').replaceChildren(el('p', { className: 'hint', textContent: 'Images, music, fonts and 3D models. Drop files anywhere in the window.' }),
    el('button', { textContent: 'Add files', onclick: () => pick.click() }), pick,
    ...p.assets.map(f => {
      const sound = /\.(wav|mp3|m4a|ogg)$/.test(f), img = /\.(png|jpe?g|webp|gif|svg)$/.test(f)
      const row = el('div', { className: 'asset' }, ...(img ? [el('img', { src: `/p/${p.key}/${p.id}/assets/${f}`, alt: '' })] : []), el('span', { textContent: f }))
      if (sound) row.append(el('button', { textContent: p.audio === f ? 'Remove from video' : 'Use as music', onclick: () => call('set_audio', { file: p.audio === f ? '' : f }) }))
      return row
    }))
}
async function upload(files) {
  for (const f of files) {
    const r = await fetch(`/api/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'x-eksena-client': 'you' }, body: f })
    if (!r.ok) warn((await r.json()).error)
  }
}

// ---- chat ----
let live = null, typing = false
const DOING = { put_scene: 'Writing a scene', edit_scene: 'Changing a scene', preview_frames: 'Checking the picture', view_asset: 'Looking at your picture', read_scene: 'Reading the code' }
const IDEAS = ['Gawan mo ako ng 10 segundong Reels para sa milk tea shop: buy 1 take 1 tuwing Biyernes', 'Birthday greeting na masaya at makulay, 8 segundo', 'Simple at eleganteng intro para sa logo ko, 5 segundo']
let talkKey = ''
function showChat(first) {
  const c = S.chat; if (!c) return
  if (first) { document.body.classList.add('chat'); const b = document.querySelector('[data-tab=chat]'); b.hidden = false; b.click(); fit() }
  const last = live?.text && c.messages.at(-1)?.text !== live.text ? live.text : '', key = JSON.stringify([S.project.id, c.messages.length, c.messages.at(-1), last, c.running, live?.doing])
  $('send').textContent = c.running ? 'Stop' : 'Send'; $('send').disabled = c.busyElsewhere; $('fresh').hidden = c.running || !c.messages.length
  $('spent').textContent = c.busyElsewhere ? 'Claude is busy in another project' : `Today: $${c.spent.toFixed(2)} of $${c.limit.toFixed(2)}`
  if (key === talkKey) return
  talkKey = key
  const box = $('talk'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 60, say = (kind, text) => el('p', { className: `msg ${kind}`, textContent: text })
  const demo = S.project.demo && !c.messages.length
  box.replaceChildren(...c.messages.map(m => say(m.role, m.text)), ...(last ? [say('assistant', last)] : []), ...(c.running ? [say('wait', DOING[live?.doing] || 'Claude is thinking')] : []),
    ...(c.messages.length || c.running ? [] : [say('assistant', demo ? 'What video do you want? This sample stays, and yours starts as a new project.' : 'What video do you want? Say who it is for, the message, and the look.'), ...IDEAS.map(t => el('button', { type: 'button', className: 'idea', textContent: t, onclick: () => { $('words').value = t; $('words').focus() } }))]))
  if (low || last) box.scrollTop = box.scrollHeight
}
$('say').onsubmit = async e => {
  e.preventDefault()
  if (S.chat.running) return post('chat/stop')
  const text = $('words').value.trim(); if (!text) return
  live = null; await post('chat/send', { text }); $('words').value = ''; $('talk').scrollTop = 1e6
}
$('words').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); if (!S.chat.running) $('say').requestSubmit() } }
$('fresh').onclick = () => { if (confirm('Clear this chat? The video stays.')) post('chat/clear') }
$('out').onclick = async () => { await post('logout'); location.reload() }

// ---- timeline ----
let wave = { file: '', peaks: [], length: 0 }
async function loadWave() {
  const p = S.project, file = p.audio ? `/p/${p.key}/${p.id}/assets/${p.audio}` : ''
  if (wave.file === file) return
  wave = { file, peaks: [], length: 0 }
  if (!file) { audio.pause(); audio.removeAttribute('src'); return }
  audio.src = file
  const mine = wave, buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch(file)).arrayBuffer()).catch(() => null)
  if (!buf || wave !== mine) return
  const d = buf.getChannelData(0), step = Math.max(1, Math.floor(buf.sampleRate / 80))
  for (let i = 0; i < d.length; i += step) { let m = 0; for (let j = i; j < i + step && j < d.length; j += 4) m = Math.max(m, Math.abs(d[j])); wave.peaks.push(m) }
  wave.length = buf.duration; drawWave()
}
function drawWave() {
  const c = document.querySelector('.lane canvas'); if (!c || !total()) return
  const w = c.width = c.clientWidth * devicePixelRatio, h = c.height = c.clientHeight * devicePixelRatio, g = c.getContext('2d')
  g.fillStyle = getComputedStyle(document.body).getPropertyValue('--sound')
  for (let x = 0; x < w; x += 3) { const s = x / w * total(); if (s > wave.length) break; const v = Math.max(.04, wave.peaks[Math.floor(s * 80)] || 0) * h * .9; g.fillRect(x, (h - v) / 2, 2, v) }
}
function showTimeline() {
  const p = S.project, d = p.duration || 10, pct = v => `${v / d * 100}%`, next = new Set()
  $('names').replaceChildren(...['Scenes', 'Visuals', 'Text', 'Camera', 'Light', 'Sound'].map(n => el('div', { textContent: n })))
  const step = [.5, 1, 2, 5, 10, 30, 60].find(s => d / s <= 14) || 120
  $('ruler').replaceChildren(...Array.from({ length: Math.ceil(d / step) }, (_, i) => { const s = el('span', { textContent: `${i * step}s` }); s.style.left = pct(i * step); return s }))
  const clip = (cls, label, a, b, key, c) => {
    const e = el('div', { className: `clip ${cls}`, textContent: label, title: label })
    Object.assign(e.style, { left: pct(a), width: pct(b - a) }); if (c) e.style.setProperty('--c', `var(--${c})`)
    e.dataset.key = key; next.add(key); return e
  }
  const lane = (...k) => el('div', { className: 'lane' }, ...k)
  $('rows').replaceChildren(
    lane(...p.scenes.map(s => { const e = clip('scene', s.title, s.start, s.start + s.duration, `${p.id}/${s.id}/${s.rev}`); e.dataset.id = s.id; const pic = el('i'); Object.assign(pic.style, { backgroundImage: `url("${pictureOf(s).src}")`, aspectRatio: `${p.width}/${p.height}` }); e.prepend(pic); return e })),
    ...TRACKS.map(tr => lane(...p.scenes.flatMap(s => s.parts.map((x, i) => x.track === tr ? clip('', x.label, s.start + x.start, s.start + x.end, `${p.id}/${s.id}/${s.rev}/${i}`, tr) : null).filter(Boolean)))),
    lane(el('canvas')))
  const before = seen; seen = next; drawWave()
  $('scenes').replaceChildren(...(p.scenes.length ? p.scenes.map(s => {
    const pic = el('i'); Object.assign(pic.style, { backgroundImage: `url("${pictureOf(s).src}")`, aspectRatio: `${p.width}/${p.height}` })
    const b = el('button', { className: 'thumb', onclick: () => { play(false); go(s.start) } }, pic, el('span', { textContent: s.title })); b.dataset.id = s.id; return b
  }) : [el('p', { className: 'hint', textContent: 'Scenes appear here as Claude writes them.' })]))
  return p.scenes.filter(s => before && !before.has(`${p.id}/${s.id}/${s.rev}`))
}
const pictures = new Map()
function pictureOf(s) {
  const src = `/p/${S.project.key}/${S.project.id}/${s.id}.thumb?v=${s.rev}`
  if (!pictures.has(src)) { const i = new Image(); i.src = src; pictures.set(src, i) }
  return pictures.get(src)
}
function fit() {
  if (!S) return
  const p = S.project, v = $('view'), k = Math.min(v.clientWidth / p.width, v.clientHeight / p.height)
  $('stage').style.transform = `scale(${k})`
  Object.assign($('fit').style, { width: `${p.width * k}px`, height: `${p.height * k}px`, transform: 'translate(-50%,-50%)' })
}

// ---- the show: watch the build, then the finished video ----
const crew = new Crew($('crew'))
$('team').prepend(...Object.entries(CREW).map(([r, c]) => { const i = el('i'); i.dataset.role = r; i.style.background = c; return i }))
const clipOf = key => document.querySelector(`.clip[data-key="${CSS.escape(key)}"]`)
const work = scenes => scenes.map(s => {
  const key = `${S.project.id}/${s.id}/${s.rev}`
  return { ...s, img: pictureOf(s), clip: clipOf(key), thumb: $('scenes').hidden ? null : document.querySelector(`.thumb[data-id="${s.id}"]`), parts: s.parts.map((x, i) => ({ ...x, clip: clipOf(`${key}/${i}`) })) }
})
const showTab = id => document.querySelector(`[data-tab=${id}]`).click()
let backTo = ''
const show = j => { if (j.kind !== 'strip' && j.kind !== 'look') (j.kind === 'check' ? j.scene.thumb : j.to.el)?.classList.add('in') }
const building = on => document.body.classList.toggle('building', on)
const ready = scenes => Promise.race([Promise.all(scenes.map(s => pictureOf(s).decode().catch(() => {}))), new Promise(r => setTimeout(r, 4000))])
// Claude just wrote these: the crew brings them in.
let delivery = 0
async function deliver(fresh) {
  const mine = ++delivery; crew.stop(); building(false)
  if (matchMedia('(prefers-reduced-motion:reduce)').matches || document.hidden) return
  const scenes = work(fresh), parts = scenes.flatMap(s => [s.clip, s.thumb, ...s.parts.map(x => x.clip)]).filter(Boolean), show_ = () => { for (const e of parts) e.style.opacity = '' }
  for (const e of parts) e.style.opacity = 0
  crewAtWork(); await ready(fresh)
  if (mine !== delivery || mode !== 'edit') return show_()
  play(false); building(true)
  await crew.run(plan(scenes, { stage: $('fit'), code: $('codetext') }), {
    onStage(s) { building(false); t = s.scene.start; paint(); if (s === crew.sets.at(-1)) play(true); else draw() },
    onLand: j => { show(j); const e = j.kind === 'check' ? j.scene.thumb : j.to.el; if (e) e.style.opacity = '' },
  })
  if (mine === delivery) { building(false); show_(); crewAtWork() }
}
// While Claude writes, the crew is on the move.
function crewAtWork() {
  const on = !!S?.chat?.running && mode === 'edit' && !matchMedia('(prefers-reduced-motion:reduce)').matches
  if (on && !crew.active) crew.idle(true)
  if (!on && crew.roam && crew.active) crew.stop()
}
let noise, ac, lastTick = 0
function tock(j) { // small sounds, made here
  if (audio.muted || !ac || ac.currentTime - lastTick < .035) return
  lastTick = ac.currentTime
  const g = ac.createGain(), at = ac.currentTime, big = j.kind === 'strip'; g.connect(ac.destination)
  g.gain.setValueAtTime(big ? .09 : .06, at); g.gain.exponentialRampToValueAtTime(.0001, at + (big ? .3 : .13))
  if (big) { noise ??= (() => { const b = ac.createBuffer(1, ac.sampleRate * .3, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b })(); const s = ac.createBufferSource(), f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(500, at); f.frequency.exponentialRampToValueAtTime(3200, at + .25); s.buffer = noise; s.connect(f).connect(g); s.start() }
  else { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = 523 * 2 ** ([0, 2, 4, 7, 9, 12, 14][j.n % 7] / 12); o.connect(g); o.start(); o.stop(at + .15) }
}
function arm() {
  if (!total() || mode !== 'edit') return
  backTo = document.querySelector('[role=tab][aria-selected=true]').dataset.tab; showTab('scenes')
  play(false); go(0); mode = 'armed'; document.activeElement?.blur()
  document.body.classList.add('away'); $('curtain').hidden = false; delivery++; building(true); $('replay').textContent = 'Stop replay'
  for (const e of document.querySelectorAll('.in')) e.classList.remove('in')
  $('codetext').textContent = ''; $('codename').textContent = 'Code'; codeKey = ''; $('activity').replaceChildren()
  const c = document.querySelector('.lane canvas'); c.style.clipPath = 'inset(0 100% 0 0)'
  crew.idle()
}
async function replay() {
  mode = 'replay'; ac ??= new AudioContext(); ac.resume()
  document.documentElement.requestFullscreen?.().catch(() => {}) // hides the browser's own bars, for clean recordings
  const p = S.project, scenes = work(p.scenes), codes = {}
  for (const s of p.scenes) call('read_scene', { id: s.id }).then(r => { codes[s.id] = r.html.slice(0, 1400) }, () => {})
  await new Promise(r => setTimeout(r, 350)) // let the window settle into full screen
  if (mode !== 'replay') return
  await ready(p.scenes)
  if (mode !== 'replay') return
  const show_ = plan(scenes, { stage: $('fit'), code: $('codetext'), full: true }), writes = show_.sets.slice(0, scenes.length), log = [], built = writes.at(-1).done
  const canvas = document.querySelector('.lane canvas'), lane = canvas.parentElement
  if (p.audio) show_.jobs.push({ role: 'sound', who: 'sound', t0: .4, t1: built, n: 999, straight: true, kind: 'sound', from: { on: lane, x: 0, y: .5 }, to: { on: lane, x: 1, y: .5 } })
  if (p.audio) show_.jobs = show_.jobs.filter(j => j.kind === 'sound' || j.who !== 'sound' || j.t0 > built + .1)
  const say = { cut: j => ['editor', `Cut ${j.scene.title} in at ${j.scene.start.toFixed(2)}s`], part: j => [j.part.track, `Placed ${j.part.label}`], check: j => ['review', `${j.scene.title} is in place`], sound: () => ['sound', `Laid in ${p.audio}`] }
  let on = null, typed = ''
  $('status').hidden = $('team').hidden = false
  const ok = await crew.run(show_, {
    all: true, head: $('head'),
    onStart(j) { if (j.kind === 'strip') $('curtain').hidden = true; if (j.kind === 'lift') j.to.el?.classList.remove('in') },
    onStage(s) { building(false); on = s },
    onLand(j, stopped) {
      if (stopped) return
      show(j); if (j.kind !== 'look') tock(j)
      const dot = $('team').querySelector(`[data-role=${j.role}]`); dot.classList.remove('hit'); void dot.offsetWidth; dot.classList.add('hit')
      if (say[j.kind]) { const [track, text] = say[j.kind](j); log.push({ track, text }); showActivity(log.slice(-40)); $('activity').scrollTop = 1e6 }
    },
    onTick(now) {
      canvas.style.clipPath = `inset(0 ${100 - 100 * Math.min(1, Math.max(0, (now - .4) / (built - .4)))}% 0 0)`
      const i = show_.sets.findLastIndex(s => now >= s.t0), w = show_.sets[i]
      if (w) { // each scene's code is typed while the scene comes together
        const html = codes[w.scene.id] || '', until = show_.sets[i + 1]?.t0 ?? w.done, text = html.slice(0, Math.ceil(html.length * Math.min(1, (now - w.t0) / (until - w.t0))))
        if (text !== typed) { typed = text; $('codename').textContent = `Code: ${w.scene.id}.html`; code(text, true); $('codetext').scrollTop = 1e6 }
      }
      if (on) { const s = on.scene; t = s.start + s.duration * Math.min(.98, .6 + (now - on.done) * .5 / s.duration); paint(); draw() }
    },
  })
  if (ok && mode === 'replay') { mode = 'theater'; theater(true) }
}
function theater(finish) {
  const f = $('fit'), a = f.getBoundingClientRect()
  mode = 'theater'; document.body.classList.add('theater', 'still'); document.body.classList.remove('away'); $('leave').hidden = false; $('curtain').hidden = $('status').hidden = $('team').hidden = true; building(false)
  if (finish) crew.burst()
  fit(); go(0)
  const b = f.getBoundingClientRect(), mid = r => [r.x + r.width / 2, r.y + r.height / 2], [ax, ay] = mid(a), [bx, by] = mid(b)
  f.animate([{ transform: `translate(-50%,-50%) translate(${ax - bx}px,${ay - by}px) scale(${a.width / b.width})` }, { transform: 'translate(-50%,-50%)' }], { duration: finish ? 200 : 650, easing: 'cubic-bezier(.7,0,.15,1)' })
    .finished.then(() => { if (mode === 'theater') play(true) }, () => {})
}
function fullScreen() { if (!total() || mode !== 'edit') return; play(false); document.activeElement?.blur(); document.documentElement.requestFullscreen?.().catch(() => {}); theater() }
function endShow() {
  if (mode === 'edit') return
  mode = 'edit'; crew.stop(); play(false); if (backTo) { showTab(backTo); backTo = '' }
  document.body.classList.remove('away', 'theater', 'still'); $('curtain').hidden = $('leave').hidden = $('status').hidden = $('team').hidden = true; building(false); $('replay').textContent = 'Replay build'
  const c = document.querySelector('.lane canvas'); if (c) c.style.clipPath = ''
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  codeKey = ''; showActivity(); $('activity').scrollTop = 1e6; fit(); paint(); draw()
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && mode !== 'edit') endShow() })
let still; addEventListener('pointermove', () => { if (mode !== 'theater') return; document.body.classList.remove('still'); clearTimeout(still); still = setTimeout(() => { if (mode === 'theater') document.body.classList.add('still') }, 1800) })
$('replay').onclick = () => mode === 'edit' ? arm() : endShow()
$('go').onclick = replay; $('leave').onclick = endShow; $('full').onclick = fullScreen
const SOUND = '<svg viewBox="0 0 16 16"><path d="M2 6v4h3l4 3.500v-11L5 6zM11 5.200v5.600c1.300-.5 2-1.600 2-2.800s-.7-2.300-2-2.800z"/></svg>', MUTED = '<svg viewBox="0 0 16 16"><path d="M2 6v4h3l4 3.500v-11L5 6zM11 6l1-1 1.500 1.500L15 5l1 1-1.500 1.500L16 9l-1 1-1.500-1.500L12 10l-1-1 1.500-1.500z"/></svg>'
$('mute').innerHTML = SOUND; $('mute').onclick = () => { audio.muted = !audio.muted; $('mute').innerHTML = audio.muted ? MUTED : SOUND; $('mute').ariaLabel = audio.muted ? 'Unmute' : 'Mute' }

// ---- export ----
let exportOpen = false
function showExport() {
  const x = S.export, d = $('exporting'); if (!exportOpen || !x) return
  const pct = Math.round(x.done / x.total * 100), row = d.querySelector('.row'), bar = d.querySelector('progress'), closeIt = el('button', { textContent: 'Close', onclick: () => d.close() })
  bar.hidden = x.status !== 'running'; bar.value = x.done / x.total
  d.querySelector('h2').textContent = { running: `Exporting, ${pct}%`, done: 'Your video is ready', failed: 'The export stopped' }[x.status]
  d.querySelector('p').textContent = x.status === 'running' ? `Frame ${x.done} of ${x.total}. You can close this and keep working.` : x.status === 'done' ? `${x.errors.length ? 'Some scenes had errors, so check the video. ' : ''}${x.path ? `Saved to ${x.path}` : 'Download it to keep a copy.'}` : x.error
  row.replaceChildren(...(x.status === 'running' ? [el('button', { textContent: 'Cancel export', className: 'quiet', onclick: () => call('cancel_export') }), closeIt]
    : x.status === 'done' ? [closeIt, el('a', { textContent: 'Download', className: 'primary', href: `/p/${S.project.key}/${x.project}/exports/${x.file}` })] : [closeIt]))
}

// ---- state from the server ----
let projKey = ''
async function update(next) {
  const switched = S?.project.id !== next.project.id, first = !S
  S = next
  const p = S.project, key = JSON.stringify([p.key, p.id, p.audio, p.scenes, p.assets, p.width])
  $('projects').replaceChildren(...S.projects.map(x => el('option', { value: x.id, textContent: x.title, selected: x.id === p.id })))
  if (S.chat) S.agent = 'Claude'
  $('agent').classList.toggle('on', !!S.agent); $('agent').querySelector('span').textContent = S.agent ? 'Claude connected' : 'Connect Claude'
  $('spec').textContent = `${p.width} × ${p.height}, ${p.fps} fps`
  $('export').disabled = !p.scenes.length
  $('agent').hidden = !!S.chat || !S.mcpPath; $('out').hidden = !S.user; showChat(first)
  if (mode !== 'replay' && !typing) showActivity()
  showExport(); crewAtWork()
  if (key === projKey) return
  if (mode !== 'edit') endShow()
  projKey = key; problems.clear(); showProblem()
  if (switched) { play(false); t = 0 }
  const empty = $('empty'); empty.hidden = !!p.scenes.length; $('fit').hidden = !p.scenes.length
  if (!p.scenes.length) empty.replaceChildren(el('h2', { textContent: 'Tell Claude what to make' }), el('p', { textContent: 'Each scene appears here as soon as it is written.' }), ...(S.agent ? [] : [el('button', { className: 'primary', textContent: 'Connect Claude', onclick: openConnect })]))
  if (switched) seen = null
  fit(); const fresh = showTimeline(); showAssets(); loadWave()
  player.setProject(p)
  $('replay').disabled = $('full').disabled = !p.scenes.length
  t = Math.min(t, total())
  const f = S.focus
  if (!first && f && f.n !== focusN && $('follow').checked) { const s = p.scenes.find(s => s.id === f.id); if (s) { play(false); t = s.start; const n = f.n; player.seek(t).then(() => { if (focusN === n && !playing) play(true) }) } }
  focusN = f?.n || 0
  paint(); draw()
  if (!first && fresh.length && $('follow').checked) deliver(fresh)
}
const events = new EventSource('/api/events')
events.onmessage = e => update(JSON.parse(e.data))
events.onerror = async () => {
  warn('The editor lost its connection and is trying again.')
  if (events.readyState === EventSource.CLOSED) { const r = await fetch('/api/events', { method: 'GET', signal: AbortSignal.timeout(3000) }).catch(() => null); if (r?.status === 401) location.reload(); else setTimeout(() => location.reload(), 5000) }
}
events.addEventListener('chat', e => {
  const d = JSON.parse(e.data)
  if (d.project !== S?.project.id) return
  live = d.end ? null : d; typing = mode === 'edit' && !!live?.code
  if (typing) { $('codename').textContent = 'Code: writing a scene'; code(live.code, true); $('codetext').scrollTop = 1e6; codeKey = '' }
  showChat()
})

// ---- controls ----
function openConnect() {
  const path = S.mcpPath
  $('cmd').textContent = `claude mcp add --scope user eksena -- node "${path}"`
  $('conf').textContent = JSON.stringify({ mcpServers: { eksena: { command: 'node', args: [path] } } }, null, 2)
  $('connect').showModal()
}
$('agent').onclick = openConnect
for (const b of document.querySelectorAll('.copy button')) b.onclick = async () => { await navigator.clipboard.writeText(b.previousElementSibling.textContent); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy' }, 1500) }
$('projects').onchange = e => call('open_project', { id: e.target.value })
$('new').onclick = () => { $('title').value = ''; $('create').showModal() }
$('create').querySelector('form').onsubmit = e => { if (e.submitter?.value === 'cancel') return; const [width, height] = document.querySelector('[name=size]:checked').value.split('x').map(Number); call('new_project', { title: $('title').value, width, height }) }
$('export').onclick = async () => { if (S.export?.status !== 'running') await call('export_video'); exportOpen = true; showExport(); $('exporting').showModal() }
$('exporting').onclose = () => { exportOpen = false }
$('play').onclick = () => play(!playing); $('home').onclick = () => go(0)
for (const b of document.querySelectorAll('[role=tab]')) b.onclick = () => {
  for (const o of document.querySelectorAll('[role=tab]')) { o.ariaSelected = String(o === b); $(o.dataset.tab).hidden = o !== b }
}
const scrub = e => { const r = $('lanes').getBoundingClientRect(); go((e.clientX - r.left) / r.width * total()) }
$('lanes').onpointerdown = e => { if (mode !== 'edit') return; play(false); $('lanes').setPointerCapture(e.pointerId); scrub(e) }
$('lanes').onpointermove = e => { if (e.buttons && mode === 'edit') scrub(e) }
addEventListener('keydown', e => {
  if (e.code === 'Escape' && mode !== 'edit') return endShow()
  if (mode === 'armed') { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); if (!e.repeat) replay() } return }
  if (mode === 'replay') return
  if (!S || e.target.closest('input,select,dialog,button,pre,textarea') && (e.target.matches('textarea') || e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') || document.querySelector('dialog[open]')) return
  const f = 1 / S.project.fps
  if (e.code === 'Space') { e.preventDefault(); play(!playing) }
  if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) arm()
  if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey) fullScreen()
  if (e.code === 'Home') go(0)
  if (e.code === 'End') go(total())
  if (e.target.closest('select')) return
  if (e.code === 'ArrowLeft') { play(false); go(t - (e.shiftKey ? 1 : f)) }
  if (e.code === 'ArrowRight') { play(false); go(t + (e.shiftKey ? 1 : f)) }
})
addEventListener('dragover', e => e.preventDefault())
addEventListener('drop', e => { e.preventDefault(); upload(e.dataTransfer.files) })
new ResizeObserver(() => { fit(); drawWave() }).observe($('view'))
$('play').innerHTML = PLAY
