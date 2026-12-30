// Lets Claude use the editor. Claude starts this file; it starts the editor if it is not open yet.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { APP, TRACKS } from './store.js'
import { GUIDE } from './guide.js'

const BASE = `http://127.0.0.1:${process.env.EKSENA_PORT || 4321}`
const ping = () => fetch(`${BASE}/api/ping`).then(r => r.json()).then(j => j.app === 'eksena', () => false)
let starting
const ensure = () => starting ??= (async () => {
  if (await ping()) return
  spawn(process.execPath, [path.join(APP, 'src', 'server.js')], { detached: true, stdio: 'ignore' }).unref()
  for (let i = 0; i < 50; i++) { await new Promise(r => setTimeout(r, 200)); if (await ping()) return }
  throw new Error('The Eksena editor did not start. Run "npm start" in its folder to see why.')
})().finally(() => { starting = null })

async function post(url, data) {
  await ensure()
  const r = await fetch(BASE + url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-eksena-client': 'claude' }, body: JSON.stringify(data) })
  const j = await r.json()
  if (!r.ok) throw new Error(j.error)
  return j
}
const server = new McpServer({ name: 'eksena', version: '0.1.0' }, {
  instructions: `Eksena is a video editor on the user's computer. You build videos in it as code scenes while the user watches at ${BASE}. Call get_guide before writing the first scene. Tell the user to open ${BASE} so they can watch.`,
})
const text = v => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] })
const tool = (name, description, inputSchema = {}, format = text) =>
  server.registerTool(name, { description, inputSchema }, async args => format(await post(`/api/call/${name}`, args)))

server.registerTool('get_guide', { description: 'How scenes work, with an example. Read this before writing the first scene.', inputSchema: {} }, async () => text(GUIDE))
tool('get_project', 'The open project: size, fps, scenes with their times, assets, music.')
tool('list_projects', 'All projects on this computer.')
tool('new_project', 'Start a new empty project and open it. Use 1080x1920 for Reels, TikTok and Shorts.', { title: z.string(), width: z.number().int().optional(), height: z.number().int().optional(), fps: z.number().int().optional().describe('12 to 60, default 30') })
tool('open_project', 'Open another project.', { id: z.string() })
tool('put_scene', 'Write a scene, or rewrite the one with this id. It appears in the editor at once.', {
  id: z.string().describe('lowercase-with-hyphens'), title: z.string(), duration: z.number().describe('seconds'),
  html: z.string().describe('the whole HTML document; must define window.frame(t)'),
  parts: z.array(z.object({ track: z.enum(TRACKS), label: z.string(), start: z.number(), end: z.number() })).describe('what happens when, in seconds from the scene start; shown on the timeline'),
  position: z.number().int().min(0).optional().describe('place in the order, from 0; default last, or unchanged for a rewrite'),
})
tool('read_scene', 'The code of a scene.', { id: z.string() })
tool('edit_scene', 'Replace one piece of text in a scene. old_text must occur exactly once.', { id: z.string(), old_text: z.string(), new_text: z.string() })
tool('arrange_scenes', 'Set the order of the scenes, and optionally new durations. List every scene.', { scenes: z.array(z.object({ id: z.string(), duration: z.number().optional() })) })
tool('remove_scene', 'Delete a scene for good.', { id: z.string() })
tool('add_asset', 'Copy an image, font, 3D model or audio file from this computer into the project. Only files the user named or gave you.', { path: z.string().describe('absolute path') })
tool('set_audio', 'Choose the audio asset that plays under the whole video. Empty string removes it.', { file: z.string() })
tool('preview_frames', 'See the video: returns pictures at the given times, and any script errors.', { times: z.array(z.number()).min(1).max(8).describe('seconds from the start of the video') }, r => ({
  content: [...r.images.map(data => ({ type: 'image', data, mimeType: 'image/jpeg' })), { type: 'text', text: r.errors.length ? `Script errors:\n${r.errors.join('\n')}` : 'No script errors.' }],
}))
tool('export_video', 'Start making the MP4 file.')
tool('export_status', 'Progress of the export, and where the file was saved.')

await server.connect(new StdioServerTransport())
const hello = () => post('/api/hello', { name: server.server.getClientVersion()?.name || 'Claude' }).catch(() => {})
server.server.oninitialized = hello
setInterval(hello, 10000)
process.stdin.on('close', () => process.exit(0))
