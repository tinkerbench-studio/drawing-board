// How a story served by the storyPage() hook is named. No browser: the page is served, not drawn.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { parseConfig } from './config.ts'
import type { Hooks } from './hooks.ts'
import { openHookedStory } from './story-side.ts'

const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-story-'))
  mkdirSync(join(dir, 'design/canvas/boards'), { recursive: true })
  writeFileSync(join(dir, 'design/canvas/boards/Ticket.map.json'), '{"story":"Pages/Ticket"}')
  return parseConfig('', dir)
}
const open = async (named: Record<string, unknown>) => {
  const hooks = { storyPage: () => ({ html: '<p></p>', ...named }) } as Hooks
  const side = await openHookedStory(project(), hooks, 'Ticket.dc.html')
  side!.close()
  return side!
}

describe('a story the storyPage() hook draws', () => {
  it('is named by the title, state name and id the hook returns', async () => {
    expect(await open({ title: 'Screens/Trip', name: 'Phone', id: 'screens-trip--phone' })).toMatchObject({ title: 'Screens/Trip', name: 'Phone', id: 'screens-trip--phone', hooked: true })
  })

  it('is named by the map entry’s story and the hook where the hook leaves a field out', async () => {
    expect(await open({})).toMatchObject({ title: 'Pages/Ticket', name: 'the project’s storyPage() hook', id: 'storyPage' })
    expect(await open({ name: 'Phone' })).toMatchObject({ title: 'Pages/Ticket', name: 'Phone', id: 'storyPage' })
  })

  it.each(['title', 'name', 'id'])('refuses a "%s" that is not one non-empty line of text', async field => {
    for (const bad of ['', '  ', 'two\nlines', 'two\rlines', 3, null]) await expect(open({ [field]: bad })).rejects.toThrow(`The storyPage() hook's "${field}" for Ticket.dc.html must be one non-empty line of text`)
  })
})
