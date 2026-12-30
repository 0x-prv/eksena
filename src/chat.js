// The chat in the editor: Claude works on one project with the editor's own tools.
import fs from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { CHAT } from './guide.js'
import { TOOLS, blocks } from './tools.js'
import { writeSafe } from './store.js'
import { costOf, priceOf } from './spend.js'

const MODEL = process.env.EKSENA_MODEL || 'claude-opus-5-6'
const EFFORT = process.env.EKSENA_EFFORT || 'medium'
const MAX_STEPS = 80, MAX_OUTPUT = 64000, FRESH_AFTER = 150000
const schemas = Object.fromEntries(Object.entries(TOOLS).map(([n, [, shape]]) => [n, z.object(shape)]))
const tools = Object.entries(TOOLS).map(([name, [description]]) => {
  const { $schema, ...input_schema } = z.toJSONSchema(schemas[name])
  return { name, description, input_schema, eager_input_streaming: true } // lets the user watch the code being written
})
const system = [{ type: 'text', text: CHAT, cache_control: { type: 'ephemeral' } }]
const image = data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })

const DID = { put_scene: i => `Wrote the scene "${i.title || i.id}"`, edit_scene: i => `Edited ${i.id}`, remove_scene: i => `Removed ${i.id}`, arrange_scenes: () => 'Arranged the scenes', set_audio: i => i.file ? `Set the music to ${i.file}` : 'Removed the music', set_project: () => 'Set up the project', view_asset: i => `Looked at ${i.file}`, preview_frames: () => 'Checked the picture' }

export function openChat({ ws, app, spend, changed, tell }) {
  const client = new Anthropic({ timeout: 15 * 60 * 1000 })
  let run = null
  const file = p => ws.store.dir(p, 'chat.json')
  const load = p => { try { return JSON.parse(fs.readFileSync(file(p), 'utf8')) } catch { return { messages: [], context: 0, notice: '' } } }
  const save = (p, c) => writeSafe(file(p), JSON.stringify(c))

  // What the person sees: their words, Claude's words, and one line for each thing Claude did.
  const cache = new Map()
  function view(p) {
    const at = fs.statSync(file(p), { throwIfNoEntry: false })?.mtimeMs || 0
    if (cache.get(p)?.at === at) return cache.get(p).out
    const c = load(p), out = []
    for (const m of c.messages) for (const b of typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content) {
      if (b.type === 'text' && b.text.trim()) out.push({ role: m.role, text: b.text })
      if (b.type === 'tool_use' && DID[b.name]) { const text = DID[b.name](b.input || {}); if (out.at(-1)?.text !== text) out.push({ role: 'did', text }) }
    }
    if (c.notice) out.push({ role: 'notice', text: c.notice })
    cache.set(p, { at, out }); return out
  }
  const state = p => ({ messages: view(p), running: run?.p === p, busyElsewhere: !!run && run.p !== p, spent: spend.today(), limit: spend.limit })

  // A stop or a restart can leave a tool call without its answer. The API needs one for each.
  function settle(c) {
    const last = c.messages.at(-1)
    if (last?.role !== 'assistant') return
    const open = last.content.filter(b => b.type === 'tool_use')
    if (open.length) c.messages.push({ role: 'user', content: open.map(b => ({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: 'Stopped before this ran.' })) })
  }

  async function ask(c, signal) {
    const [, out] = priceOf(MODEL), max = Math.min(MAX_OUTPUT, Math.floor(spend.left() / out * 1e6))
    if (max < 4000) return null // not enough left today for a useful answer
    const stream = client.beta.messages.stream({
      model: MODEL, max_tokens: max, system, tools, messages: c.messages,
      output_config: { effort: EFFORT }, cache_control: { type: 'ephemeral' },
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    }, { signal })
    let live = '', written = 0, raw = '', tool = null, last = 0
    const push = (extra, force) => { if (force || Date.now() - last > 120) { last = Date.now(); tell({ project: run.p, ...extra }) } }
    stream.on('streamEvent', e => {
      if (e.type === 'content_block_start') { tool = e.content_block.type === 'tool_use' ? e.content_block.name : null; raw = ''; if (tool) push({ text: live, doing: tool }, true) }
      if (e.type !== 'content_block_delta') return
      if (e.delta.type === 'text_delta') { live += e.delta.text; written += e.delta.text.length; push({ text: live }) }
      if (e.delta.type === 'input_json_delta') {
        raw += e.delta.partial_json; written += e.delta.partial_json.length
        if (tool === 'put_scene') { const i = raw.search(/"html"\s*:\s*"/); if (i >= 0) push({ text: live, doing: tool, code: readable(raw.slice(raw.indexOf('"', i + 6) + 1).slice(-1800)) }) }
      }
    })
    try {
      const message = await stream.finalMessage()
      spend.add(ws.name, costOf(message.model, message.usage))
      return message
    } catch (e) {
      // The bill for a cut-off answer is not reported, so estimate it, on the high side.
      const u = stream.currentMessage?.usage
      if (u) spend.add(ws.name, costOf(MODEL, { ...u, iterations: null, output_tokens: Math.max(u.output_tokens || 0, Math.ceil(written / 2.5) + 500) }))
      throw e
    }
  }
  const readable = s => s.replace(/\\$/, '').replace(/\\(u[0-9a-f]{4}|.)/gi, (_, c) => c === 'n' ? '\n' : c === 't' ? '  ' : c === 'r' ? '' : c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : c)

  async function work(p, c, signal) {
    let broken = 0
    for (let step = 0; step < MAX_STEPS; step++) {
      let m
      try { m = await ask(c, signal); broken = 0 }
      catch (e) { if (signal.aborted || e instanceof Anthropic.APIError || broken++ >= 2) throw e; continue } // unreadable tool input or a dropped line: ask again
      if (!m) return `Today's limit of $${spend.limit.toFixed(2)} is used up. Your video is saved; continue tomorrow, or raise the limit.`
      const u = m.usage
      c.context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0)
      const calls = m.content.filter(b => b.type === 'tool_use')
      if (m.stop_reason === 'refusal') return 'Claude could not help with that request. Try asking in another way.'
      if (m.stop_reason !== 'tool_use') {
        if (calls.length) return 'Claude ran out of room in the middle of a step. Send "continue" to go on.'
        if (m.content.length) { c.messages.push({ role: 'assistant', content: m.content }); save(p, c) }
        return m.stop_reason === 'end_turn' ? '' : 'The answer was cut off. Send "continue" to go on.'
      }
      c.messages.push({ role: 'assistant', content: m.content }); save(p, c); changed()
      const results = []
      for (const call of calls) {
        const r = { type: 'tool_result', tool_use_id: call.id }
        try {
          if (signal.aborted) throw new Error('Stopped before this ran.')
          if (!Object.hasOwn(schemas, call.name)) throw new Error(`There is no tool "${call.name}".`)
          const args = schemas[call.name].safeParse(call.input)
          if (!args.success) throw new Error(`Invalid input: ${z.prettifyError(args.error)}`)
          r.content = blocks(call.name, await app.on(p, call.name, args.data, 'claude'), image)
        } catch (e) { r.is_error = true; r.content = e.message }
        results.push(r)
      }
      c.messages.push({ role: 'user', content: results }); save(p, c); changed()
      if (signal.aborted) return 'Stopped.'
    }
    return 'This is taking many steps, so Claude paused. Send "continue" to go on.'
  }
  const explain = e => e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError ? 'The Claude API key does not work. Check it in the settings of the server.'
    : e instanceof Anthropic.RateLimitError ? 'Claude is getting too many requests. Wait a minute, then send "continue".'
    : e instanceof Anthropic.BadRequestError ? (/credit balance/i.test(e.message) ? 'The Claude API account has no credit left. Add credit in the Claude Console.' : 'Claude could not read this chat. Start a new chat; the video stays.')
    : e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError ? 'Claude cannot be reached right now. Wait a moment, then send "continue".'
    : 'Something went wrong. Send "continue" to try again.'

  return {
    state,
    send(text) {
      text = String(text || '').trim().slice(0, 8000)
      if (!text) throw new Error('Write a message first.')
      if (run) throw new Error('Claude is still working. Wait, or press Stop.')
      // The sample stays as it is: a first message starts a new video.
      if (ws.store.load(app.current()).demo) app.ops.new_project({ title: text.split('\n')[0].slice(0, 40) }, 'you')
      const p = app.current(), c = load(p), abort = new AbortController()
      if (c.context > FRESH_AFTER) { c.messages = []; c.context = 0 } // long chats cost more each step; the project itself holds the work
      settle(c); c.notice = ''; c.messages.push({ role: 'user', content: [{ type: 'text', text }] }); save(p, c)
      run = { p, abort }
      work(p, c, abort.signal).catch(e => { if (abort.signal.aborted) return 'Stopped.'; console.error('Chat:', e.message); return explain(e) })
        .then(notice => { run = null; if (fs.existsSync(ws.store.dir(p))) { settle(c); c.notice = notice; save(p, c) } tell({ project: p, end: true }); changed() })
      changed(); return { ok: true }
    },
    stop() { run?.abort.abort(); return { ok: true } },
    clear() { const p = app.current(); if (run?.p === p) throw new Error('Stop Claude first.'); save(p, { messages: [], context: 0, notice: '' }); changed(); return { ok: true } },
  }
}
