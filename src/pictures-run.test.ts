// The browser half end to end. It needs a Chromium: PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH (CI sets it to the runner's
// Chrome); without one these tests are skipped.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { fallbackChromium, thisMachine } from './chromium.ts'
import { comparePictures, launch, serve, storyShot, whichChromium } from './pictures-run.ts'

const chromium = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH

/** Draws each page's markup to a PNG named after it, in a new folder. */
const pictures = async (pages: Record<string, string>, widths: Record<string, number> = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-pictures-'))
  const { chromium: browser } = await import('playwright-core')
  const b = await browser.launch({ executablePath: chromium! })
  try {
    for (const [name, html] of Object.entries(pages)) {
      const page = await b.newPage({ viewport: { width: widths[name] ?? 400, height: 300 } })
      await page.setContent(`<body style="margin:0;background:#fff;font:16px sans-serif">${html}</body>`)
      await page.screenshot({ path: join(dir, name), fullPage: true })
      await page.close()
    }
  } finally {
    await b.close()
  }
  return dir
}

/** A PNG's size, and the `r,g,b` of each point asked for. */
const read = async (path: string, points: [number, number][]) => {
  const { chromium: browser } = await import('playwright-core')
  const b = await browser.launch({ executablePath: chromium! })
  try {
    const page = await b.newPage()
    return await page.evaluate(
      async ([url, asked]) => {
        const img = await new Promise<HTMLImageElement>(done => Object.assign(new Image(), { onload: (e: Event) => done(e.target as HTMLImageElement), src: url }))
        const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        return { width: img.width, height: img.height, colours: asked.map(([x, y]) => ctx.getImageData(x, y, 1, 1).data.slice(0, 3).join(',')) }
      },
      [`data:image/png;base64,${readFileSync(path).toString('base64')}`, points] as const,
    )
  } finally {
    await b.close()
  }
}

// With no variable and no setting, a machine whose playwright-core build is missing (a Claude Code cloud session
// pins its own) still starts a Chromium from a known place. Skipped on a machine with none.
const unset = { ...thisMachine(), env: { ...process.env, PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: undefined } }
describe.skipIf(fallbackChromium(unset) === undefined)('launch with nothing named', () => {
  it('starts a Chromium: playwright-core\'s own, else a known place', { timeout: 60000 }, async () => {
    const chosen = await whichChromium({ machine: unset })
    expect(['playwright-core', 'known place']).toContain(chosen.source)
    const browser = await launch({ machine: unset })
    try {
      const page = await browser.newPage()
      await page.setContent('<h1>Trips</h1>')
      expect(await page.textContent('h1')).toBe('Trips')
    } finally {
      await browser.close()
    }
  })
})

describe.skipIf(chromium === undefined)('compare-pictures in Chromium', () => {
  it('outlines what changed, sees nothing in a picture that did not, and skips one with no pair', { timeout: 60000 }, async () => {
    const top = '<h1 style="margin:20px">Trips</h1>'
    const before = await pictures({ 'same.png': top, 'page.png': `${top}<p style="margin:20px">Paris</p>`, 'gone.png': top })
    const after = await pictures({ 'same.png': top, 'page.png': `${top}<p style="margin:20px">Lisbon, for three nights</p>` })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    // What an earlier run left: the image of a pair that is identical now goes, and one for no pair of this run stays.
    mkdirSync(out)
    writeFileSync(join(out, 'same-before-after.png'), 'from an earlier run')
    writeFileSync(join(out, 'gone-before-after.png'), 'from an earlier run')
    mkdirSync(join(out, 'crops'))
    writeFileSync(join(out, 'crops/same-crop.png'), 'from an earlier run')
    const logged: string[] = []
    const log = console.log
    console.log = (line: string) => void logged.push(line)
    let found: Record<string, number>
    try {
      found = await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    } finally {
      console.log = log
    }
    expect(found['same.png']).toBe(0)
    expect(found['page.png']).toBeGreaterThan(0)
    // The output folder's pictures are the full images only; the crop of the one change is in a folder of its own.
    expect(readdirSync(out).sort()).toEqual(['crops', 'gone-before-after.png', 'groups.txt', 'page-before-after.png'])
    expect(readdirSync(join(out, 'crops'))).toEqual(['page-crop.png'])
    expect(logged).toEqual([expect.stringMatching(/^page-before-after\.png: \d+ regions? changed.*, cropped in crops\/page-crop\.png$/), 'groups.txt: 1 changed picture in 1 group.', '1 identical picture: no before/after image written'])
  })

  it('crops every changed region, before beside after, at the pictures\' own size, and leaves the full image whole', { timeout: 60000 }, async () => {
    // Two changes far apart on a tall page: a red block that turns blue near the top, a green one that turns black far below.
    const block = (top: number, colour: string) => `<div style="position:absolute;left:100px;top:${top}px;width:200px;height:20px;background:${colour}"></div>`
    const tall = '<div style="height:700px"></div>'
    const before = await pictures({ 'page.png': tall + block(50, '#ff0000') + block(500, '#00ff00') })
    const after = await pictures({ 'page.png': tall + block(50, '#0000ff') + block(500, '#000000') })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    const crop = await read(join(out, 'crops/page-crop.png'), [[50, 78], [346, 78], [50, 194], [346, 194]])
    // Columns 60 to 339 (the change and 40 px of context); two parts of 100 rows each, under a 28 px banner, 16 px apart.
    expect([crop.width, crop.height]).toEqual([2 * 280 + 16, 28 + 100 + 16 + 100])
    expect(crop.colours).toEqual(['255,0,0', '0,0,255', '0,255,0', '0,0,0'])
    expect((await read(join(out, 'page-before-after.png'), [])).width).toBe(2250)
  })

  it('keeps a changed block that reaches the right-hand edge in the crop', { timeout: 60000 }, async () => {
    const block = (left: number, width: number, colour: string) => `<div style="position:absolute;left:${left}px;top:50px;width:${width}px;height:20px;background:${colour}"></div>`
    const before = await pictures({ 'page.png': block(20, 20, '#000000') + block(300, 100, '#ff0000') })
    const after = await pictures({ 'page.png': block(20, 20, '#000000') + block(300, 100, '#0000ff') })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    const crop = await read(join(out, 'crops/page-crop.png'), [[399, 78], [2 * 400 + 16 - 1, 78]])
    expect(crop.width).toBe(2 * 400 + 16)
    expect(crop.colours).toEqual(['255,0,0', '0,0,255'])
  })

  it('keeps an inserted block that reaches the right-hand edge in the crop', { timeout: 60000 }, async () => {
    // In the flow of a page taller than the window, so the panel only adds rows: none of them has a row before to differ from.
    const line = (text: string) => `<div style="padding-left:20px;height:40px">${text}</div>`
    const panel = '<div style="margin-left:300px;width:100px;height:60px;background:#ff0000"></div>'
    const rest = Array.from({ length: 10 }, (_, i) => line(`Trip ${i}`)).join('')
    const before = await pictures({ 'page.png': line('Trips') + rest })
    const after = await pictures({ 'page.png': line('Trips') + panel + rest })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    expect((await read(join(out, 'crops/page-crop.png'), [])).width).toBe(2 * 400 + 16)
  })

  it('says to open the full image when the pixels differ only outside the outlines, and drops an earlier crop', { timeout: 60000 }, async () => {
    const side = (colour: string) => `<div style="position:absolute;left:0;top:0;width:40px;height:600px;background:${colour}"></div>`
    const before = await pictures({ 'page.png': side('#ff0000') })
    const after = await pictures({ 'page.png': side('#0000ff') })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    expect(existsSync(join(out, 'crops/page-crop.png'))).toBe(true)
    const logged: string[] = []
    const log = console.log
    console.log = (line: string) => void logged.push(line)
    try {
      await comparePictures({ before, after, out, fromX: 60, left: 'BEFORE', right: 'AFTER' })
    } finally {
      console.log = log
    }
    expect(logged).toEqual(['page-before-after.png: no visible change, but the pixels differ: open the full image', 'groups.txt: 1 changed picture in 1 group.', '0 identical pictures: no before/after image written'])
    expect(existsSync(join(out, 'crops/page-crop.png'))).toBe(false)
  })

  it('groups pairs that changed the same way wherever the change sits, and names each changed pair once', { timeout: 60000 }, async () => {
    // One shared badge, on pages with different headings and neighbours, at different places; and one that turns another colour.
    const badge = (left: number, top: number, colour: string) => `<div style="position:absolute;left:${left}px;top:${top}px;width:60px;height:20px;background:${colour}"></div>`
    const beside = (text: string, top: number) => `<div style="position:absolute;left:10px;top:${top}px">${text}</div>`
    // The same panel added to two pages, under different headings and at different places across.
    const line = (text: string) => `<div style="padding-left:20px;height:40px">${text}</div>`
    const panel = '<div style="margin-left:100px;width:100px;height:60px;background:#ff0000"></div>'
    const page = (colour: string) => ({
      'home.png': beside('Home', 50) + badge(200, 50, colour),
      'trips.png': line('Your trips') + beside('All of them', 150) + badge(300, 150, colour),
      'other.png': beside('Home', 50) + badge(200, 50, colour === '#ff0000' ? colour : '#00ff00'),
    })
    const before = await pictures({ ...page('#ff0000'), 'list.png': line('List') + line('One'), 'plan.png': line('Plan a trip') + line('Two') + line('Three') })
    const after = await pictures({ ...page('#0000ff'), 'list.png': line('List') + panel + line('One'), 'plan.png': line('Plan a trip') + line('Two') + panel.replace('margin-left:100px', 'margin-left:220px') + line('Three') })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    expect(readFileSync(join(out, 'groups.txt'), 'utf8')).toBe(
      [
        '5 changed pictures in 3 groups.',
        'Group 1 (2 pictures): open crops/home-crop.png\n  home\n  trips',
        'Group 2 (2 pictures): open crops/list-crop.png\n  list\n  plan',
        'Group 3 (1 picture): open crops/other-crop.png\n  other',
      ].join('\n\n') + '\n',
    )
    // A later run with nothing changed leaves no summary behind.
    await comparePictures({ before, after: before, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    expect(existsSync(join(out, 'groups.txt'))).toBe(false)
  })

  it('does not group a change that differs only by theme or only by width', { timeout: 60000 }, async () => {
    // The badge has its own colours, so its pixels are the same under each theme and at each width.
    const badge = (colour: string) => `<div style="position:absolute;left:100px;top:50px;width:60px;height:20px;background:${colour}"></div>`
    const dark = '<div style="position:fixed;inset:0;background:#111"></div>'
    const widths = { 'phone.png': 390 }
    const page = (colour: string) => ({ 'light.png': badge(colour), 'dark.png': dark + badge(colour), 'phone.png': badge(colour) })
    const before = await pictures(page('#ff0000'), widths)
    const after = await pictures(page('#0000ff'), widths)
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    expect(readFileSync(join(out, 'groups.txt'), 'utf8')).toMatch(/^3 changed pictures in 3 groups\./)
  })

  it('does not group changes that differ only in their before pixels or in a later region', { timeout: 60000 }, async () => {
    const badge = (top: number, colour: string) => `<div style="position:absolute;left:100px;top:${top}px;width:60px;height:20px;background:${colour}"></div>`
    const before = await pictures({
      'from-red.png': badge(50, '#ff0000'),
      'from-green.png': badge(50, '#00ff00'),
      'then-green.png': badge(30, '#ff0000') + badge(200, '#ff0000'),
      'then-black.png': badge(30, '#ff0000') + badge(200, '#ff0000'),
    })
    const after = await pictures({
      'from-red.png': badge(50, '#0000ff'),
      'from-green.png': badge(50, '#0000ff'),
      'then-green.png': badge(30, '#ffff00') + badge(200, '#00ff00'),
      'then-black.png': badge(30, '#ffff00') + badge(200, '#000000'),
    })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    expect(readFileSync(join(out, 'groups.txt'), 'utf8')).toMatch(/^4 changed pictures in 4 groups\./)
  })

  it('outlines a plain background colour that changed across the whole width', { timeout: 60000 }, async () => {
    const before = await pictures({ 'plain.png': '' })
    const after = await pictures({ 'plain.png': '<div style="position:fixed;inset:0;background:#ddd"></div>' })
    const out = join(mkdtempSync(join(tmpdir(), 'drawing-board-out-')), 'compared')
    const found = await comparePictures({ before, after, out, fromX: 0, left: 'BEFORE', right: 'AFTER' })
    // One region on each side; the AFTER banner says "no visible change" when its side has none.
    expect(found['plain.png']).toBe(2)
  })
})

describe('story-shot', () => {
  it('lists the story ids of a built Storybook with no browser, and refuses a folder that is not one', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'drawing-board-storybook-'))
    mkdirSync(dir, { recursive: true })
    await expect(storyShot({ dir, list: true })).rejects.toThrow(/not a built Storybook/)
    writeFileSync(join(dir, 'iframe.html'), '<html></html>')
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ entries: { a: { id: 'pages-a--one' }, d: { id: 'pages-a--docs', type: 'docs' } } }))
    const logged: string[] = []
    const log = console.log
    console.log = (line: string) => void logged.push(line)
    try {
      await storyShot({ dir, list: true })
    } finally {
      console.log = log
    }
    expect(logged).toEqual(['pages-a--one'])
  })
})

describe('serve', () => {
  it('serves a Storybook built under a path both there and at the root, and nothing outside its folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'drawing-board-serve-'))
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'iframe.html'), '<script type="module" src="/storybook/assets/iframe.js"></script>')
    writeFileSync(join(dir, 'assets/iframe.js'), 'export {}')
    const { server, base } = await serve(dir)
    try {
      const status = async (path: string) => (await fetch(`${base}${path}`)).status
      expect(await status('/storybook/assets/iframe.js')).toBe(200)
      expect(await status('/assets/iframe.js')).toBe(200)
      expect(await status('/storybook/iframe.html')).toBe(200)
      expect(await status('/storybook/../../etc/passwd')).not.toBe(200)
      expect(await status('/storybook/assets/missing.js')).toBe(404)
    } finally {
      server.close()
    }
  })
})
