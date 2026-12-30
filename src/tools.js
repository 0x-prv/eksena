// What Claude can do. Shared by the MCP server and the chat inside the editor.
import { z } from 'zod'
import { TRACKS } from './store.js'

const time = z.number(), id = z.string()
export const TOOLS = {
  get_project: ['The project: size, fps, scenes with their times, assets, music.', {}],
  put_scene: ['Write a scene, or rewrite the one with this id. It appears in the editor at once.', {
    id: id.describe('lowercase-with-hyphens'), title: z.string(), duration: z.number().describe('seconds'),
    parts: z.array(z.object({ track: z.enum(TRACKS), label: z.string(), start: time, end: time })).describe('what happens when, in seconds from the scene start; shown on the timeline'),
    position: z.number().int().min(0).optional().describe('place in the order, from 0; default last, or unchanged for a rewrite'),
    html: z.string().describe('the whole HTML document; must define window.frame(t)'),
  }],
  read_scene: ['The code of a scene.', { id }],
  edit_scene: ['Replace one piece of text in a scene. old_text must occur exactly once.', { id, old_text: z.string(), new_text: z.string() }],
  arrange_scenes: ['Set the order of the scenes, and optionally new durations. List every scene.', { scenes: z.array(z.object({ id, duration: z.number().optional() })) }],
  remove_scene: ['Delete a scene for good.', { id }],
  set_audio: ['Choose the audio asset that plays under the whole video. Empty string removes it.', { file: z.string() }],
  set_project: ['Rename the project or change its size. Use 1080x1920 for Reels, TikTok and Shorts. Change the size before writing scenes.', { title: z.string().optional(), width: z.number().int().optional(), height: z.number().int().optional(), fps: z.number().int().optional().describe('12 to 60') }],
  view_asset: ['Look at a picture in the project, such as a logo or photo.', { file: z.string() }],
  preview_frames: ['See the video: returns pictures at the given times, and any script errors.', { times: z.array(z.number()).min(1).max(8).describe('seconds from the start of the video') }],
}
// Tool results as content blocks, in the shape the caller needs for pictures.
export function blocks(name, r, image) {
  if (name === 'preview_frames') return [...r.images.map(image), { type: 'text', text: r.errors.length ? `Script errors:\n${r.errors.join('\n')}` : 'No script errors.' }]
  if (name === 'view_asset') return [image(r.data), { type: 'text', text: `${r.width} × ${r.height}. Transparent areas are shown grey.` }]
  return [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }]
}
