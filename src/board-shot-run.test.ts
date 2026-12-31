// board-shot and compare end to end, on a stand-in project: a snapshot with one board and a built Storybook whose one
// story differs from it. Needs a Chromium (PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH); without one it is skipped.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { boardShot, boardShots, compareStories } from './board-shot-run.ts'
import { parseConfig } from './config.ts'

const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), text)
}

/** A project whose Ticket board has Save and Export, and whose story has Save and Keep. */
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-shot-'))
  const page = (buttons: string) => `<main style="padding:20px"><h1>Trips</h1>${buttons}</main>`
  write(dir, 'design/canvas/boards/Ticket.dc.html', `<!doctype html><body>${page('<button id="save">Save</button> <button>Export</button>')}</body>`)
  write(dir, 'design/canvas/boards/Ticket.map.json', '{"story":"Pages/Ticket"}')
  write(dir, 'design/canvas/boards/Ticket.meta.json', JSON.stringify({ file: 'Ticket.dc.html', title: null, page: null, w: 600, h: 300, copy: { hash: 'x', version: 'v7' } }))
  write(dir, 'design/canvas/artifact.json', '{"artifact":"https://claude.ai/artifact/x"}')
  write(dir, 'storybook-static/index.json', JSON.stringify({ entries: { a: { id: 'pages-ticket--default', title: 'Pages/Ticket', name: 'Default', type: 'story' } } }))
  write(dir, 'storybook-static/iframe.html', `<!doctype html><body><div id="storybook-root">${page('<button id="save">Save</button> <button>Keep</button> <details><summary>More</summary><button>Hidden</button></details>')}</div></body>`)
  return { dir, config: parseConfig('', dir) }
}

// Refused before a browser starts, so these run with no Chromium.
describe('annotate refusals', () => {
  const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
  const annotate = (dir: string, ...args: string[]) => spawnSync(process.execPath, [cli, 'annotate', ...args], { cwd: dir, encoding: 'utf8' })

  it('refuses a board with no differences file, naming the file, and writes no picture', { timeout: 30000 }, () => {
    const { dir } = project()
    write(dir, 'drawing-board.config.json', '{"requireDifferences":true}')
    const run = annotate(dir, '--board', 'Ticket.dc.html')
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('Ticket.dc.html has no differences file')
    expect(run.stderr.replaceAll('\\', '/')).toContain('write design/canvas/differences/Ticket.json.')
    expect(existsSync(join(dir, 'reports'))).toBe(false)
  })

  it('exits after refusing a storyPage() value, rather than hang on the boards server', { timeout: 30000 }, () => {
    const { dir } = project()
    write(dir, 'hooks.mjs', "export const storyPage = () => ({ html: '<p></p>', name: '' })")
    write(dir, 'drawing-board.config.json', '{"hooks":"hooks.mjs"}')
    const run = spawnSync(process.execPath, [cli, 'annotate', '--board', 'Ticket.dc.html'], { cwd: dir, encoding: 'utf8', timeout: 20000 })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('"name" for Ticket.dc.html must be one non-empty line')
    expect(existsSync(join(dir, 'reports'))).toBe(false)
  })

  it('names the file in the folder the differences setting names', async () => {
    const { dir } = project()
    const config = parseConfig(JSON.stringify({ requireDifferences: true, differences: 'elsewhere' }), dir)
    await expect(boardShot(config, { board: 'Ticket.dc.html' })).rejects.toThrow(/write elsewhere.Ticket\.json\./)
    expect(existsSync(config.out)).toBe(false)
  })

  it('fails each such board when no board is named', async () => {
    const { dir } = project()
    const config = parseConfig(JSON.stringify({ requireDifferences: true }), dir)
    const { made, failed } = await boardShots(config, {})
    expect(made).toEqual([])
    expect(failed).toEqual([expect.stringMatching(/^Ticket\.dc\.html: Ticket\.dc\.html has no differences file/)])
    expect(existsSync(config.out)).toBe(false)
  })
})

describe.skipIf(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH === undefined)('board-shot and compare in Chromium', () => {
  it('with requireDifferences off, seeds a board with no differences file from the comparison', { timeout: 60000 }, async () => {
    const { dir } = project()
    const md = readFileSync((await boardShot(parseConfig(JSON.stringify({ requireDifferences: false }), dir), { board: 'Ticket.dc.html' })).legend, 'utf8')
    expect(md).toMatch(/found by comparing the two sides' wording/)
    expect(md).toMatch(/\| 1 \| Red \| \*\*button: Export\*\*/)
  })

  it('with requireDifferences on, draws a board that has its differences file', { timeout: 60000 }, async () => {
    const { dir } = project()
    write(dir, 'design/canvas/differences/Ticket.json', JSON.stringify({ differences: [] }))
    const { image } = await boardShot(parseConfig(JSON.stringify({ requireDifferences: true }), dir), { board: 'Ticket.dc.html' })
    expect(existsSync(image)).toBe(true)
  })

  it('names a hooked story by the title, state name and id the hook returns, and says the hook drew it', { timeout: 60000 }, async () => {
    const { dir } = project()
    rmSync(join(dir, 'storybook-static'), { recursive: true })
    write(dir, 'hooks.mjs', `export const storyPage = () => ({ html: '<h1>Trips</h1>', title: 'Screens/Trip', name: 'Phone', id: 'screens-trip--phone' })`)
    const md = readFileSync((await boardShot(parseConfig(JSON.stringify({ hooks: 'hooks.mjs' }), dir), { board: 'Ticket.dc.html' })).legend, 'utf8')
    expect(md).toContain('Story: Screens/Trip › Phone (screens-trip--phone)')
    expect(md).toContain('Shot from the page the project’s storyPage() hook draws')
    expect(md).not.toContain('built Storybook')
  })

  it('says a story of a built Storybook was shot from one', { timeout: 60000 }, async () => {
    const { config } = project()
    const md = readFileSync((await boardShot(config, { board: 'Ticket.dc.html' })).legend, 'utf8')
    expect(md).toContain('Shot from a built Storybook')
    expect(md).not.toContain('storyPage() hook')
  })

  it('numbers the differences the comparison finds, with no differences file', { timeout: 60000 }, async () => {
    const { config } = project()
    const { image, legend } = await boardShot(config, { board: 'Ticket.dc.html' })
    expect(existsSync(image)).toBe(true)
    const md = readFileSync(legend, 'utf8')
    expect(md).toMatch(/\| 1 \| Red \| \*\*button: Export\*\*: On the board only/)
    expect(md).toMatch(/\| 2 \| Green \| \*\*button: Keep\*\*: In the story only/)
    expect(md).toMatch(/button “Export” \(\d+×\d+ at \d+, \d+\) \| Not drawn/)
    expect(md).toContain('copy read at version v7')
    expect(md).not.toMatch(/Hidden/)
    expect(md).toMatch(/1 is left out because it is not visible in the picture/)
    expect(md).toContain('Story: Pages/Ticket › Default (pages-ticket--default)')
    expect(image.replaceAll('\\', '/')).toMatch(/reports\/design-canvas\/shots\/Ticket-side-by-side\.png$/)
  })

  it('shoots every board a story shows when no board is named', { timeout: 60000 }, async () => {
    const { config } = project()
    const { made, failed } = await boardShots(config, {})
    expect(failed).toEqual([])
    expect(made.map(f => f.split(/[\\/]/).at(-1))).toEqual(['Ticket-side-by-side.png'])
  })

  it('draws each configured theme when no --theme is given, and one picture for --theme', { timeout: 90000 }, async () => {
    const { dir } = project()
    const themed = parseConfig(JSON.stringify({ themes: ['dark', 'light'] }), dir)
    const names = (made: string[]) => made.map(f => f.split(/[\\/]/).at(-1))
    expect(names((await boardShots(themed, {})).made)).toEqual(['Ticket-side-by-side-dark.png', 'Ticket-side-by-side-light.png'])
    expect(names((await boardShots(themed, { theme: 'light' })).made)).toEqual(['Ticket-side-by-side.png'])
  })

  it('draws the differences file instead, and refuses a selector that has drifted', { timeout: 60000 }, async () => {
    const { dir, config } = project()
    write(dir, 'design/canvas/differences/Ticket.json', JSON.stringify({ differences: [{ title: 'Save button', detail: 'Same words, checked by hand.', board: '#save', story: '#save' }] }))
    const md = readFileSync((await boardShot(config, { board: 'Ticket.dc.html' })).legend, 'utf8')
    expect(md).toMatch(/\| 1 \| Red \| \*\*Save button\*\*: Same words, checked by hand\. \| `#save` \(/)
    expect(md).not.toMatch(/found by comparing/)
    write(dir, 'design/canvas/differences/Ticket.json', JSON.stringify({ differences: [{ title: 'Gone', detail: 'x', board: '#gone', story: null }] }))
    await expect(boardShot(config, { board: 'Ticket.dc.html' })).rejects.toThrow(/nothing matches "#gone"/)
  })

  it('reads the differences list from the folder the differences setting names', { timeout: 60000 }, async () => {
    const { dir } = project()
    write(dir, 'elsewhere/Ticket.json', JSON.stringify({ differences: [{ title: 'Save button', detail: 'Kept in another folder.', board: '#save', story: '#save' }] }))
    const md = readFileSync((await boardShot(parseConfig(JSON.stringify({ differences: 'elsewhere' }), dir), { board: 'Ticket.dc.html' })).legend, 'utf8')
    expect(md).toMatch(/\| 1 \| Red \| \*\*Save button\*\*: Kept in another folder\./)
  })

  it('draws the story the project’s storyPage() hook returns, with no built Storybook, and names it in the banner', { timeout: 60000 }, async () => {
    const { dir } = project()
    rmSync(join(dir, 'storybook-static'), { recursive: true })
    write(dir, 'hooks.mjs', `export const storyPage = ({ board, story }) => ({ html: '<main style="padding:20px"><h1>Trips</h1><button id="save">Save</button> <button>Keep</button></main>' })`)
    const { image, legend } = await boardShot(parseConfig(JSON.stringify({ hooks: 'hooks.mjs' }), dir), { board: 'Ticket.dc.html' })
    expect(existsSync(image)).toBe(true)
    const md = readFileSync(legend, 'utf8')
    expect(md).toContain('Story: Pages/Ticket › the project’s storyPage() hook (storyPage)')
    expect(md).toMatch(/\*\*button: Export\*\*: On the board only/)
    expect(md).toMatch(/\*\*button: Keep\*\*: In the story only/)
  })

  it('compares every mapped board with its story, writing the report', { timeout: 60000 }, async () => {
    const { config } = project()
    const report = await compareStories(config)
    expect(report).toMatch(/## Ticket\.dc\.html ↔ Pages\/Ticket › Default/)
    expect(report).toMatch(/Only on the board[^\n]*\n- button: Export/)
    expect(report).toMatch(/Only in the story[^\n]*\n- button: Keep/)
    expect(readFileSync(join(config.out, 'compare.md'), 'utf8')).toBe(report)
  })

  it('takes a story’s markup from the storyMarkup() hook, with no built Storybook', { timeout: 60000 }, async () => {
    const { dir } = project()
    rmSync(join(dir, 'storybook-static'), { recursive: true })
    write(dir, 'hooks.mjs', `export const storyMarkup = ({ story }) => '<main><h1>Trips</h1><button>Save</button> <button>Keep</button></main>'`)
    const report = await compareStories(parseConfig(JSON.stringify({ hooks: 'hooks.mjs' }), dir))
    expect(report).toMatch(/## Ticket\.dc\.html ↔ Pages\/Ticket › the project’s storyMarkup\(\) hook/)
    expect(report).toMatch(/Only on the board[^\n]*\n- button: Export/)
    expect(report).toMatch(/Only in the story[^\n]*\n- button: Keep/)
  })

  it('falls back to the built Storybook when the hook returns nothing for a story', { timeout: 60000 }, async () => {
    const { dir } = project()
    write(dir, 'hooks.mjs', 'export const storyMarkup = () => undefined')
    expect(await compareStories(parseConfig(JSON.stringify({ hooks: 'hooks.mjs' }), dir))).toMatch(/## Ticket\.dc\.html ↔ Pages\/Ticket › Default/)
  })

  it('with the compare options on, names the closest state of a story with several and the order', { timeout: 60000 }, async () => {
    const { dir } = project()
    write(dir, 'storybook-static/index.json', JSON.stringify({ entries: { a: { id: 'pages-ticket--default', title: 'Pages/Ticket', name: 'Default', type: 'story' }, b: { id: 'pages-ticket--empty', title: 'Pages/Ticket', name: 'Empty', type: 'story' } } }))
    const iframe = readFileSync(join(dir, 'storybook-static/iframe.html'), 'utf8')
    write(dir, 'storybook-static/iframe.html', iframe)
    const report = await compareStories(parseConfig(JSON.stringify({ compare: { order: true, closestState: true } }), dir))
    expect(report).toMatch(/## Ticket\.dc\.html ↔ Pages\/Ticket › (Default|Empty)/)
    expect(report).toMatch(/Closest story state: (Default|Empty)\./)
    expect(report).toMatch(/Order: /)
  })
})
