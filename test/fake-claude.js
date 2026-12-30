// A stand-in for the Claude API: checks each request and streams the next scripted answer. No cost, no key.
import http from 'node:http'
export function fakeClaude(port) {
  const requests = [], script = []
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c
    const b = JSON.parse(raw); requests.push(b)
    const next = script.shift() || { text: 'Tapos na.' }
    if (next.status) { res.writeHead(next.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'no' } })) }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = e => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    const usage = { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
    send({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage } })
    let i = 0
    if (next.text) { send({ type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } }); send({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: next.text } }); send({ type: 'content_block_stop', index: i++ }) }
    if (next.hang) return // until the client gives up
    for (const [name, input] of next.tools || []) {
      send({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: `toolu_${requests.length}_${i}`, name, input: {} } })
      const j = JSON.stringify(input)
      for (let k = 0; k < j.length; k += 60) { send({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: j.slice(k, k + 60) } }); if (next.slow) await new Promise(r => setTimeout(r, next.slow)) }
      send({ type: 'content_block_stop', index: i++ })
    }
    send({ type: 'message_delta', delta: { stop_reason: next.stop || (next.tools ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { ...usage, output_tokens: next.out || 1000 } })
    send({ type: 'message_stop' }); res.end()
  }).listen(port, '127.0.0.1')
  return { requests, script, close: () => { server.closeAllConnections(); server.close() } }
}
export const scene = color => `<!doctype html><html><head><style>body{margin:0;background:${color};color:#fff;font:800 160px system-ui}</style></head><body><h1 id="a">Kape Tala</h1><script>\nwindow.frame = t => { a.style.transform = "translateY(" + E.prog(t, 0, 1) * 300 + "px)" }\n</script></body></html>`
