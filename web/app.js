import { Player } from './player.js'
const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const TRACKS = ['visuals', 'text', 'camera', 'light']
const PLAY = '<svg viewBox="0 0 16 16"><path d="M4 2.500v11l9-5.500z"/></svg>', PAUSE = '<svg viewBox="0 0 16 16"><path d="M3 2.500h3.500v11H3zM9.500 2.500H13v11H9.500z"/></svg>'
async function call(op, args = {}) {
  const r = await fetch(`/api/call/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-eksena-client': 'you' }, body: JSON.stringify(args) })
  const j = await r.json()
  if (!r.ok) { warn(j.error); throw new Error(j.error) }
  return j
}
let S = null, t = 0, playing = false, base = 0, began = 0, busy = false, focusN = 0, seen = new Set(), codeKey = '', warnTimer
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
  for (const c of document.querySelectorAll('.scene')) c.classList.toggle('now', c.dataset.id === now)
  showCode(now)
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
function showActivity() {
  const box = $('activity'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 40
  box.replaceChildren(...(S.log.length ? S.log.map(l => {
    const row = el('div', { className: 'entry' }, el('b', { textContent: l.track }), el('span', { textContent: l.text }))
    row.style.setProperty('--c', `var(--${l.track})`); return row
  }) : [el('p', { className: 'hint', textContent: 'What Claude does shows up here, step by step.' })]))
  if (low) box.scrollTop = box.scrollHeight
}
async function showCode(id) {
  if ($('code').hidden) return
  const s = S.project.scenes.find(s => s.id === id), key = s ? `${S.project.id}/${id}/${s.rev}` : ''
  if (key === codeKey) return
  codeKey = key; $('codename').textContent = s ? `${id}.html` : 'No scenes yet'
  if (!s) { $('codetext').textContent = ''; return }
  const { html } = await call('read_scene', { id })
  if (codeKey === key) { $('codetext').textContent = html; $('codetext').scrollTop = 0 }
}
function showAssets() {
  const p = S.project, pick = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => upload(pick.files) })
  $('assets').replaceChildren(el('p', { className: 'hint', textContent: 'Images, music, fonts and 3D models. Drop files anywhere in the window.' }),
    el('button', { textContent: 'Add files', onclick: () => pick.click() }), pick,
    ...p.assets.map(f => {
      const sound = /\.(wav|mp3|m4a|ogg)$/.test(f), img = /\.(png|jpe?g|webp|gif|svg)$/.test(f)
      const row = el('div', { className: 'asset' }, ...(img ? [el('img', { src: `/p/${p.id}/assets/${f}`, alt: '' })] : []), el('span', { textContent: f }))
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

// ---- timeline ----
let wave = { file: '', peaks: [], length: 0 }
async function loadWave() {
  const p = S.project, file = p.audio ? `/p/${p.id}/assets/${p.audio}` : ''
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
    next.add(key); if (seen.size && !seen.has(key)) e.classList.add('fresh'); return e
  }
  const lane = (...k) => el('div', { className: 'lane' }, ...k)
  $('rows').replaceChildren(
    lane(...p.scenes.map(s => { const e = clip('scene', s.title, s.start, s.start + s.duration, `${p.id}/${s.id}/${s.rev}`); e.dataset.id = s.id; return e })),
    ...TRACKS.map(tr => lane(...p.scenes.flatMap(s => s.parts.map((x, i) => x.track === tr ? clip('', x.label, s.start + x.start, s.start + x.end, `${p.id}/${s.id}/${s.rev}/${i}`, tr) : null).filter(Boolean)))),
    lane(el('canvas')))
  next.add('init'); seen = next; drawWave()
}
function fit() {
  if (!S) return
  const p = S.project, v = $('view'), k = Math.min(v.clientWidth / p.width, v.clientHeight / p.height)
  $('stage').style.transform = `scale(${k})`
  Object.assign($('fit').style, { width: `${p.width * k}px`, height: `${p.height * k}px`, transform: 'translate(-50%,-50%)' })
}

// ---- export ----
let exportOpen = false
function showExport() {
  const x = S.export, d = $('exporting'); if (!exportOpen || !x) return
  const pct = Math.round(x.done / x.total * 100), row = d.querySelector('.row'), bar = d.querySelector('progress'), closeIt = el('button', { textContent: 'Close', onclick: () => d.close() })
  bar.hidden = x.status !== 'running'; bar.value = x.done / x.total
  d.querySelector('h2').textContent = { running: `Exporting, ${pct}%`, done: 'Your video is ready', failed: 'The export stopped' }[x.status]
  d.querySelector('p').textContent = x.status === 'running' ? `Frame ${x.done} of ${x.total}. You can close this and keep working.` : x.status === 'done' ? `${x.errors.length ? 'Some scenes had errors, so check the video. ' : ''}Saved to ${x.path}` : x.error
  row.replaceChildren(...(x.status === 'running' ? [el('button', { textContent: 'Cancel export', className: 'quiet', onclick: () => call('cancel_export') }), closeIt]
    : x.status === 'done' ? [closeIt, el('a', { textContent: 'Download', className: 'primary', href: `/p/${x.project}/exports/${x.file}` })] : [closeIt]))
}

// ---- state from the server ----
let projKey = ''
async function update(next) {
  const switched = S?.project.id !== next.project.id, first = !S
  S = next
  const p = S.project, key = JSON.stringify([p.id, p.audio, p.scenes, p.assets, p.width])
  $('projects').replaceChildren(...S.projects.map(x => el('option', { value: x.id, textContent: x.title, selected: x.id === p.id })))
  $('agent').classList.toggle('on', !!S.agent); $('agent').querySelector('span').textContent = S.agent ? 'Claude connected' : 'Connect Claude'
  $('spec').textContent = `${p.width} × ${p.height}, ${p.fps} fps`
  $('export').disabled = !p.scenes.length
  showActivity(); showExport()
  if (key === projKey) return
  projKey = key; problems.clear(); showProblem()
  if (switched) { play(false); t = 0 }
  const empty = $('empty'); empty.hidden = !!p.scenes.length; $('fit').hidden = !p.scenes.length
  if (!p.scenes.length) empty.replaceChildren(el('h2', { textContent: 'Tell Claude what to make' }), el('p', { textContent: 'Each scene appears here as soon as it is written.' }), ...(S.agent ? [] : [el('button', { className: 'primary', textContent: 'Connect Claude', onclick: openConnect })]))
  fit(); showTimeline(); showAssets(); loadWave()
  player.setProject(p)
  t = Math.min(t, total())
  const f = S.focus
  if (!first && f && f.n !== focusN && $('follow').checked) { const s = p.scenes.find(s => s.id === f.id); if (s) { play(false); t = s.start; const n = f.n; player.seek(t).then(() => { if (focusN === n && !playing) play(true) }) } }
  focusN = f?.n || 0
  paint(); draw()
}
const events = new EventSource('/api/events')
events.onmessage = e => update(JSON.parse(e.data))
events.onerror = () => warn('The editor lost its connection. Check that Eksena is still running.')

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
  showCode(player.at(t)?.id)
}
const scrub = e => { const r = $('lanes').getBoundingClientRect(); go((e.clientX - r.left) / r.width * total()) }
$('lanes').onpointerdown = e => { play(false); $('lanes').setPointerCapture(e.pointerId); scrub(e) }
$('lanes').onpointermove = e => { if (e.buttons) scrub(e) }
addEventListener('keydown', e => {
  if (!S || e.target.closest('input,select,dialog,button,pre') && e.code !== 'ArrowLeft' && e.code !== 'ArrowRight' || document.querySelector('dialog[open]')) return
  const f = 1 / S.project.fps
  if (e.code === 'Space') { e.preventDefault(); play(!playing) }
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
