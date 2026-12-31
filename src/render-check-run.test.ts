// render-check end to end, on a stand-in project: boards and a built Storybook with one fault of each kind, a clean
// board, and each way a render or the whole run fails. Needs a Chromium (PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH); without
// one the browser tests are skipped.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

import { parseConfig } from './config.ts'
import { renderCheck } from './render-check-run.ts'

/** How many pages the browser still gives before it is gone, as after a crash. */
const pages = vi.hoisted(() => ({ left: Infinity }))
vi.mock('./pictures-run.ts', async original => {
  const real = await original<typeof import('./pictures-run.ts')>()
  const launch: typeof real.launch = async options => {
    const browser = await real.launch(options)
    const open = browser.newPage.bind(browser)
    browser.newPage = async (...args) => {
      if (pages.left-- <= 0) throw new Error('the browser has been closed')
      const page = await open(...args)
      if (pages.left === 0) page.close = async () => Promise.reject(new Error('the browser has been closed'))
      return page
    }
    return browser
  }
  return { ...real, launch }
})

const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), text)
}

const page = (body: string) => `<!doctype html><html lang="en"><head><title>t</title></head><body style="margin:0;background:#fff;color:#000">${body}</body></html>`
const big = 'style="width:60px;height:60px"'
const CLEAN = `<main><h1>Trips</h1><button ${big}>Save</button><label style="display:block;height:50px">Name <input style="height:48px;width:100px"></label><p>Read the <a href="#a">small print</a> first.</p><label style="display:block;width:200px;height:50px"><input type="checkbox"> Keep me</label><button disabled style="width:10px;height:10px">x</button><div style="overflow-x:auto;width:100px"><div style="width:900px">A long row</div></div><button style="position:absolute;width:1px;height:1px;padding:0;border:0;overflow:hidden">Skip</button><details><summary style="height:50px">More</summary><button style="width:10px;height:10px">y</button></details></main>`
const FAULTS = '<main><div class="wide" style="width:900px;height:10px;background:#ccc">w</div><button style="width:20px;height:20px">Go</button><p class="faint" style="color:#ccc">Faint words</p><input id="q" style="width:100px;height:50px"><div style="overflow-x:auto;width:100px"><div style="width:2000px">A long row</div></div></main>'

/** A board, its map entry and the story that shows it (none when `story` is null). */
const board = (dir: string, name: string, html: string | null, entry: object | null = { story: `Pages/${name}` }) => {
  if (html !== null) write(dir, `design/canvas/boards/${name}.dc.html`, html)
  if (entry !== null) write(dir, `design/canvas/boards/${name}.map.json`, JSON.stringify(entry))
  write(dir, `design/canvas/boards/${name}.meta.json`, JSON.stringify({ file: `${name}.dc.html`, title: null, page: null, w: 600, h: 300 }))
}

/** A project of the given boards, with a built Storybook whose stories are `stories` (title → body; a body of null draws nothing). */
const project = (stories: Record<string, string | null> = {}, settings: object = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-render-'))
  write(dir, 'drawing-board.config.json', JSON.stringify(settings))
  const entries = Object.keys(stories).map(title => [title, { id: `${title.toLowerCase().replace('/', '-')}--default`, title, name: 'Default', type: 'story' }] as const)
  write(dir, 'storybook-static/index.json', JSON.stringify({ entries: Object.fromEntries(entries) }))
  const bodies = Object.fromEntries(entries.map(([title, e]) => [e.id, stories[title]]))
  write(dir, 'storybook-static/iframe.html', page(`<div id="storybook-root"></div><script>const q = new URLSearchParams(location.search); const body = ${JSON.stringify(bodies)}[q.get('id')]; if (body) document.getElementById('storybook-root').innerHTML = body; if (q.get('globals') === 'theme:dark') document.getElementById('storybook-root').insertAdjacentHTML('beforeend', '<button style="width:10px;height:10px">d</button>')</script>`))
  return { dir, config: parseConfig(JSON.stringify(settings), dir) }
}

const command = (cwd: string, args: string[]) => spawnSync(process.execPath, ['--experimental-strip-types', fileURLToPath(new URL('./cli.ts', import.meta.url)), 'render-check', ...args], { cwd, encoding: 'utf8' })

const lines = (report: string, start: string) => report.split('\n').filter(l => l.startsWith(start))

describe.skipIf(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH === undefined)('render-check in Chromium', () => {
  it('reports each kind of finding on the board and on its story, at both widths', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Bad': FAULTS })
    board(dir, 'Bad', page(FAULTS))
    const { report, passed } = await renderCheck(config, { boards: ['Bad.dc.html'] })
    expect(passed).toBe(false)
    // At 1280 nothing scrolls sideways; at 390 the 900px block does. Everything else is found at both widths.
    for (const subject of ['Bad.dc.html', 'story pages-bad--default']) {
      expect(report).toContain(`${subject} at 390px: sideways scroll: the page is 900px wide; widest: div.wide "w"`)
      expect(report).not.toContain(`${subject} at 1280px: sideways scroll`)
      for (const width of [1280, 390]) {
        expect(report).toContain(`${subject} at ${width}px: target under 44px: button "Go" is 20×20`)
        expect(report).toContain(`${subject} at ${width}px: low contrast: p.faint "Faint words" is 1.6:1, needs 4.5:1`)
        expect(report).toMatch(new RegExp(`${subject} at ${width}px: unlabelled control: input#q \\(`))
      }
    }
    expect(report).toContain('Checked 4 of 4 renders: 14 findings, 8 not measured.')
  })

  it('asks every kind of control for a name, finds short targets and looks inside shadow roots', { timeout: 90000 }, async () => {
    const tall = 'style="display:inline-block;width:60px;height:60px"'
    const unnamed = `<main><button ${tall}></button><a href="#a" ${tall}></a><select ${tall}></select><div role="tab" tabindex="0" ${tall}></div><div role="treeitem" tabindex="0" ${tall}></div><button style="width:100px;height:20px">Short</button><div id="host"></div></main><script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<button style="width:10px;height:10px">s</button>'</script>`
    const { dir, config } = project()
    board(dir, 'Names', page(unnamed), { none: 'a part' })
    write(dir, 'design/canvas/boards/Names.dc.html', page(unnamed))
    const { report } = await renderCheck(config, { boards: ['Names.dc.html'] })
    for (const element of ['button', 'a', 'select', 'div']) expect(report).toContain(`Names.dc.html at 390px: unlabelled control: ${element} (`)
    // The tab and the tree item, each by its own rule.
    expect(lines(report, 'Names.dc.html at 390px: unlabelled control: div')).toHaveLength(2)
    expect(report).toContain('Names.dc.html at 390px: target under 44px: button "Short" is 100×20')
    expect(report).toContain('Names.dc.html at 390px: target under 44px: button "s" is 16×10')
  })

  it('asks for a name by each of the other axe-core rules', { timeout: 90000 }, async () => {
    const tall = 'style="display:inline-block;width:60px;height:60px"'
    const dot = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs='
    const unnamed = `<main><input id="input-button" type="button" ${tall}><input id="input-image" type="image" src="${dot}" ${tall}><details><summary id="summary" ${tall}></summary></details><img alt="Map" src="${dot}" usemap="#m" ${tall}><map name="m"><area id="area" href="#a" shape="rect" coords="0,0,60,60"></map><div id="command" role="link" tabindex="0" ${tall}></div><div id="field" role="textbox" tabindex="0" ${tall}></div><div id="toggle" role="switch" aria-checked="false" tabindex="0" ${tall}></div><div role="listbox" aria-label="List"><div id="option" role="option" tabindex="0" ${tall}></div></div></main>`
    const { dir, config } = project()
    board(dir, 'Rules', page(unnamed), { none: 'a part' })
    const { report } = await renderCheck(config, { boards: ['Rules.dc.html'] })
    for (const element of ['input#input-button', 'input#input-image', 'summary#summary', 'area#area', 'div#command', 'div#field', 'div#toggle', 'div#option'])
      expect(report).toContain(`Rules.dc.html at 390px: unlabelled control: ${element} (`)
  })

  it('names the element it could not measure, and reports no sideways scroll where the page hides or clips it', { timeout: 90000 }, async () => {
    const wide = '<div style="width:900px;height:10px;background:#ccc">w</div>'
    const over = '<p id="over" style="background-image:linear-gradient(#fff,#000)">Over a picture</p>'
    const { dir, config } = project()
    board(dir, 'Over', page(over), { none: 'a part' })
    board(dir, 'Hidden', page(`<style>body{overflow-x:hidden}</style>${wide}`), { none: 'a part' })
    board(dir, 'Clipped', page(`<style>html{overflow-x:clip}</style>${wide}`), { none: 'a part' })
    const { report, passed } = await renderCheck(config, { boards: ['Over.dc.html', 'Hidden.dc.html', 'Clipped.dc.html'] })
    expect(report).toContain('Over.dc.html at 390px: not measured: contrast of p#over "Over a picture" (bgGradient)')
    expect(report).not.toContain('sideways scroll')
    expect(passed).toBe(true)
  })

  it('reports a page export the build does not have as not checked, and still draws the title’s stories', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Good': CLEAN })
    board(dir, 'Good', page(CLEAN), { story: 'Pages/Good', page: 'Missing' })
    const { report, passed } = await renderCheck(config, { boards: ['Good.dc.html'] })
    expect(report).toContain('the story of Good.dc.html at 390px: not checked: No story titled "Pages/Good" with the export Missing')
    expect(report).toContain('Checked 4 of 6 renders')
    expect(passed).toBe(false)
  })

  it('keeps what it measured when the browser goes, and lists the rest as not checked', { timeout: 90000 }, async () => {
    const { dir, config } = project()
    board(dir, 'One', page(FAULTS), { none: 'a part' })
    board(dir, 'Two', page(FAULTS), { none: 'a part' })
    // Two pages are given: the first closes, the second cannot be closed, and there is no third.
    pages.left = 2
    try {
      const { report, passed } = await renderCheck(config, { boards: ['One.dc.html', 'Two.dc.html'] })
      expect(report).toContain('One.dc.html at 1280px: target under 44px: button "Go" is 20×20')
      expect(report).toContain('One.dc.html at 390px: target under 44px: button "Go" is 20×20')
      for (const width of [1280, 390]) expect(report).toContain(`Two.dc.html at ${width}px: not checked: the browser has been closed`)
      expect(passed).toBe(false)
    } finally {
      pages.left = Infinity
    }
  })

  it('passes a board and a story with nothing wrong: with a small box in a big label, a disabled button, a link in a sentence, a scrolling row, screen reader text and a closed details', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Good': CLEAN })
    board(dir, 'Good', page(CLEAN))
    expect(await renderCheck(config, { boards: ['Good.dc.html'] })).toEqual({ report: 'Checked 4 of 4 renders: nothing found.', passed: true })
  })

  it('checks only the boards named, at the desktop width asked for', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Good': CLEAN, 'Pages/Bad': FAULTS })
    board(dir, 'Good', page(CLEAN))
    board(dir, 'Bad', page(FAULTS))
    const { report } = await renderCheck(config, { boards: ['Bad.dc.html'], width: 800 })
    expect(report).toContain('Bad.dc.html at 800px: sideways scroll')
    expect(report).not.toContain('Good')
    expect(report).not.toContain('1280px')
  })

  it('draws the stories in each of the project’s themes, or the one asked for', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Good': CLEAN }, { themes: ['light', 'dark'] })
    board(dir, 'Good', page(CLEAN))
    const both = await renderCheck(config, { boards: ['Good.dc.html'] })
    expect(both.report).toContain('story pages-good--default (dark) at 390px: target under 44px: button "d" is 16×10')
    expect(both.report).toContain('Checked 6 of 6 renders')
    const light = await renderCheck(config, { boards: ['Good.dc.html'], theme: 'light' })
    expect(light).toEqual({ report: 'Checked 4 of 4 renders: nothing found.', passed: true })
  })

  it('reports a board or story it cannot render as not checked, with the reason', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Blank': null, 'Pages/Throws': CLEAN, 'Pages/Script': CLEAN })
    board(dir, 'Blank', page(''))
    board(dir, 'Throws', page(`${CLEAN}<script>throw new Error('boom')</script>`))
    board(dir, 'Script', page(`${CLEAN}<script src="./missing.js"></script>`))
    board(dir, 'NoCopy', null, { story: 'Pages/Nowhere' })
    board(dir, 'NoMap', page(CLEAN), null)
    board(dir, 'Unbuilt', null, { none: 'not built' })
    const { report, passed } = await renderCheck(config, { boards: ['Blank.dc.html', 'Throws.dc.html', 'Script.dc.html', 'NoCopy.dc.html', 'NoMap.dc.html', 'Unbuilt.dc.html'], timeout: 1500 })
    expect(passed).toBe(false)
    for (const width of [1280, 390]) {
      expect(report).toContain(`Blank.dc.html at ${width}px: not checked: nothing was drawn in 1.5 s`)
      expect(report).toContain(`story pages-blank--default at ${width}px: not checked: nothing was drawn in 1.5 s`)
      expect(report).toContain(`Throws.dc.html at ${width}px: not checked: a script error: boom`)
      expect(report).toContain(`Script.dc.html at ${width}px: not checked: HTTP 404 for /missing.js`)
      expect(report).toContain(`NoCopy.dc.html at ${width}px: not checked: no copy in `)
      expect(report).toContain(`the story of NoCopy.dc.html at ${width}px: not checked: No story titled "Pages/Nowhere"`)
      expect(report).toContain(`the story of NoMap.dc.html at ${width}px: not checked: the board has no map entry`)
    }
    expect(report).toContain('Unbuilt.dc.html: no story to check (mapped none: not built).')
    expect(lines(report, 'Throws.dc.html').every(l => l.includes('not checked'))).toBe(true)
  })

  it('reports a page that cannot be loaded, a missing stylesheet, a bad story id and a page that stops answering as not checked', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Style': CLEAN, 'Pages/Id': CLEAN })
    board(dir, 'Style', page(`${CLEAN}<link rel="stylesheet" href="./missing.css">`))
    board(dir, 'Id', page(CLEAN))
    board(dir, 'Stuck', page(`${CLEAN}<script>Object.defineProperty(document, 'fonts', { value: { ready: new Promise(() => {}) } })</script>`), { none: 'a part' })
    // A page that keeps axe-core from running: the measuring never answers.
    board(dir, 'Deaf', page(`${CLEAN}<script>Object.defineProperty(window, 'axe', { value: { run: () => new Promise(() => {}) } })</script>`), { none: 'a part' })
    // A folder under a board's name is listed as a copy and cannot be loaded.
    board(dir, 'Folder', null, { none: 'a part' })
    mkdirSync(join(dir, 'design/canvas/boards/Folder.dc.html'))
    write(dir, 'storybook-static/index.json', JSON.stringify({ entries: { a: { id: 'pages-id--bad_id', title: 'Pages/Id', name: 'Default', type: 'story' }, d: { id: 'pages-id--docs', title: 'Pages/Id', name: 'Docs', type: 'docs' }, b: { id: 'pages-style--default', title: 'Pages/Style', name: 'Default', type: 'story' } } }))
    const { report, passed } = await renderCheck(config, { boards: ['Style.dc.html', 'Id.dc.html', 'Stuck.dc.html', 'Deaf.dc.html', 'Folder.dc.html'], timeout: 3000 })
    expect(passed).toBe(false)
    expect(report).toContain('Style.dc.html at 390px: not checked: HTTP 404 for /missing.css')
    expect(report).toContain('story pages-id--bad_id at 390px: not checked: "pages-id--bad_id" is not a story id')
    expect(report).toContain('Stuck.dc.html at 390px: not checked: the page did not answer in 3 s')
    expect(report).toContain('Deaf.dc.html at 390px: not checked: the page did not answer in 3 s')
    expect(report).toContain('Folder.dc.html at 390px: not checked: page.goto: net::ERR_HTTP_RESPONSE_CODE_FAILURE')
    expect(report).not.toContain('--docs')
    expect(report).not.toContain('Call log')
  })

  it('prints the report and exits 1 for a fault or a render not checked, 0 for none, from the command line', { timeout: 90000 }, () => {
    const { dir } = project({ 'Pages/Good': CLEAN, 'Pages/Bad': FAULTS })
    board(dir, 'Good', page(CLEAN))
    board(dir, 'Bad', page(FAULTS))
    board(dir, 'NoCopy', null, { none: 'not built' })
    const faulty = command(dir, ['--boards', 'Bad.dc.html'])
    expect(faulty.status).toBe(1)
    expect(faulty.stdout).toContain('story pages-bad--default at 390px: target under 44px: button "Go" is 20×20')
    const unchecked = command(dir, ['--boards', 'NoCopy.dc.html'])
    expect([unchecked.status, unchecked.stdout.includes('NoCopy.dc.html at 390px: not checked: no copy')]).toEqual([1, true])
    const clean = command(dir, ['--boards', 'Good.dc.html'])
    expect([clean.status, clean.stdout]).toEqual([0, 'Checked 4 of 4 renders: nothing found.\n'])
  })

  it('reports a story Storybook shows an error for as not checked', { timeout: 90000 }, async () => {
    const { dir, config } = project({ 'Pages/Err': CLEAN })
    board(dir, 'Err', page(CLEAN))
    write(dir, 'storybook-static/iframe.html', page('<div id="storybook-root"></div><div class="sb-errordisplay">Cannot read props</div>'))
    const { report, passed } = await renderCheck(config, { boards: ['Err.dc.html'] })
    expect(report).toContain('story pages-err--default at 390px: not checked: Storybook shows an error: Cannot read props')
    expect(passed).toBe(false)
  })

  it('checks the page the storyPage() hook draws, with no built Storybook, and says when the hook fails', { timeout: 90000 }, async () => {
    const { dir, config } = project({}, { hooks: 'hooks.mjs', storybook: 'no-such-build' })
    board(dir, 'Good', page(CLEAN))
    board(dir, 'Broken', page(CLEAN))
    write(dir, 'hooks.mjs', `export const storyPage = ({ board }) => { if (board === 'Broken.dc.html') throw new Error('no markup'); return { html: ${JSON.stringify(page(FAULTS))} } }`)
    const { report } = await renderCheck(config, { boards: ['Good.dc.html', 'Broken.dc.html'] })
    expect(report).toContain('the story of Good.dc.html at 1280px: target under 44px: button "Go" is 20×20')
    expect(report).toContain('the story of Broken.dc.html at 390px: not checked: the storyPage() hook failed: no markup')
  })
})

describe('what render-check refuses', () => {
  it('refuses an unknown board name, naming it, and checks nothing', async () => {
    const { dir, config } = project({ 'Pages/Good': CLEAN })
    board(dir, 'Good', page(CLEAN))
    await expect(renderCheck(config, { boards: ['Good.dc.html', '../Nope.dc.html'] })).rejects.toThrow(/^No board "\.\.\/Nope\.dc\.html" in the snapshot/)
  })

  it('refuses a missing Storybook build, or one with no iframe.html, with the reason', async () => {
    const { dir, config } = project({ 'Pages/Good': CLEAN })
    board(dir, 'Good', page(CLEAN))
    await expect(renderCheck(config, { boards: ['Good.dc.html'], storybook: join(dir, 'nowhere') })).rejects.toThrow(/nowhere is not a built Storybook \(no index\.json\)/)
    write(dir, 'half/index.json', '{"entries":{}}')
    await expect(renderCheck(config, { boards: ['Good.dc.html'], storybook: join(dir, 'half') })).rejects.toThrow(/no iframe\.html/)
    write(dir, 'half/iframe.html', 'x')
    write(dir, 'half/index.json', 'not json')
    await expect(renderCheck(config, { boards: ['Good.dc.html'], storybook: join(dir, 'half') })).rejects.toThrow(/index\.json cannot be read/)
  })

  it('exits 1 with the reason from the command line', () => {
    const { dir } = project()
    board(dir, 'Good', page(CLEAN))
    const unknown = command(dir, ['--boards', 'Nope.dc.html'])
    expect([unknown.status, unknown.stdout]).toEqual([1, ''])
    expect(unknown.stderr).toMatch(/No board "Nope\.dc\.html"/)
    const none = command(dir, [])
    expect(none.status).toBe(1)
    expect(none.stderr).toMatch(/Name the boards to check/)
  })
})

describe.skipIf(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH === undefined)('render-check and clipped text', () => {
  /** The `text cut off` findings of one board at one width. */
  const cutOff = async (body: string, width: number) => {
    const { dir, config } = project()
    board(dir, 'Cut', page(body), { none: 'a part' })
    const { report } = await renderCheck(config, { boards: ['Cut.dc.html'] })
    expect(report).not.toContain('not checked')
    return lines(report, `Cut.dc.html at ${width}px: text cut off: `).map(l => l.split(': text cut off: ')[1])
  }
  const WORDS = 'A sentence long enough to run well past the edge of a small box'
  const small = 'width:100px;white-space:nowrap;overflow:hidden'

  it('names each element that cuts text off, at both widths, on the board and its story', { timeout: 90000 }, async () => {
    const body = `<main>
      <div class="side" style="${small}">${WORDS}</div>
      <div class="clip" style="width:100px;white-space:nowrap;overflow:clip"><span>${WORDS}</span></div>
      <div class="short" style="height:30px;line-height:20px;overflow:hidden">one<br>two<br>three</div>
      <div class="gone" style="height:40px;line-height:20px;overflow:hidden"><p style="margin:0;height:40px">shown</p><p style="margin:0">wholly below</p></div>
      <div class="outer" style="width:100px;overflow:hidden"><div style="width:300px;overflow-x:auto"><div style="width:600px">${WORDS}</div></div></div>
      <div class="phone" style="width:100%;max-width:600px;white-space:nowrap;overflow:hidden">${WORDS} and on</div>
      </main>`
    const { dir, config } = project({ 'Pages/Cut': body })
    board(dir, 'Cut', page(body))
    // Text slotted into a shadow root is cut off by the box around the slot. The stand-in story runs no script.
    board(dir, 'Slot', page(`<main><div id="host">${WORDS}</div></main><script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<div class="shadow" style="${small}"><slot></slot></div>'</script>`), { none: 'a part' })
    const { report, passed } = await renderCheck(config, { boards: ['Cut.dc.html', 'Slot.dc.html'] })
    expect(passed).toBe(false)
    for (const subject of ['Cut.dc.html', 'story pages-cut--default']) {
      for (const width of [1280, 390]) {
        for (const name of ['div.side', 'div.clip', 'div.short', 'div.gone', 'div.outer']) expect(report).toContain(`${subject} at ${width}px: text cut off: ${name} "`)
      }
      expect(report).toContain(`${subject} at 390px: text cut off: div.phone "`)
      expect(report).not.toContain(`${subject} at 1280px: text cut off: div.phone`)
    }
    for (const width of [1280, 390]) expect(report).toContain(`Slot.dc.html at ${width}px: text cut off: div.shadow`)
  })

  it('names the page when html or body cuts text off its side', { timeout: 90000 }, async () => {
    for (const root of ['html', 'body']) {
      const found = await cutOff(`<style>${root}{overflow-x:hidden}</style><p style="width:900px;text-align:right">${WORDS}</p><p style="white-space:nowrap;margin-left:200px">${WORDS}</p>`, 390)
      expect(found).toHaveLength(1)
      expect(found[0]).toMatch(new RegExp(`^${root}`))
      // Words straight in the body, and words in an element that has no box of its own.
      for (const text of [`<div style="white-space:nowrap"></div>${WORDS} ${WORDS}`, `<span style="display:contents">${WORDS} ${WORDS}</span>`])
        expect(await cutOff(`<style>${root}{overflow-x:hidden}body{white-space:nowrap}</style><h1>Trips</h1>${text}`, 390)).toHaveLength(1)
    }
  })

  it('names a box that holds the absolute or fixed text in it, a picture, and a box cut only under its border', { timeout: 90000 }, async () => {
    const inside = (name: string, style: string, position = 'absolute') => `<div class="${name}" style="width:100px;height:20px;overflow:hidden;${style}"><span style="position:${position};white-space:nowrap">${WORDS}</span></div>`
    const found = await cutOff(`<main style="width:300px">${inside('relative', 'position:relative')}${inside('moved', 'transform:translateX(0)', 'fixed')}${inside('will', 'will-change:transform')}${inside('slid', 'translate:0')}${inside('contained', 'contain:paint', 'fixed')}
      <svg class="chart" width="50" height="30"><text x="0" y="20">${WORDS}</text></svg>
      <div class="edge" style="width:100px;border-right:100px solid #000;overflow:hidden;white-space:nowrap">A sentence a bit long</div>
      <div id="host"></div><div class="bare" style="width:100px;overflow:hidden;white-space:nowrap"><div id="words"></div></div></main><script>document.getElementById('words').attachShadow({ mode: 'open' }).innerHTML = '${WORDS}'; document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<div class="own" style="width:100px;overflow:hidden;white-space:nowrap">${WORDS}</div>'</script>`, 390)
    expect(found.map(f => f!.split(' ')[0])).toEqual(['div.relative', 'div.moved', 'div.will', 'div.slid', 'div.contained', 'svg.chart', 'div.edge', 'div.own', 'div.bare'])
    // The outer box is judged only on what the inner one shows, on each side.
    expect(await cutOff(`<div class="round" style="width:200px;overflow:hidden"><div class="in" style="width:100px;overflow:hidden;white-space:nowrap">${WORDS}</div></div>`, 390)).toEqual([expect.stringMatching(/^div\.in /)])
  })

  it('names the page when text below or left of it cannot be scrolled to, and a body that clips as its own box', { timeout: 90000 }, async () => {
    const below = `<p>Top</p><div style="height:1000px"></div><p>Below</p>`
    for (const style of ['html,body{height:100%;overflow:hidden}', 'body{overflow:hidden}', 'html{overflow-y:clip}'])
      expect(await cutOff(`<style>${style}</style>${below}`, 390)).toHaveLength(1)
    expect(await cutOff(below, 390)).toEqual([])
    expect(await cutOff('<style>html{overflow:auto}body{height:40px;overflow:hidden}</style><p>one</p><p>two</p>', 390)).toEqual([expect.stringMatching(/^body /)])
    expect(await cutOff(`<style>body{overflow-x:hidden}</style><p style="margin-left:-40px">${WORDS}</p>`, 390)).toHaveLength(1)
  })

  it('leaves out text shortened with an ellipsis or a line clamp, and still reports what an ellipsis does not cover', { timeout: 90000 }, async () => {
    const ellipsis = `${small};text-overflow:ellipsis`
    expect(await cutOff(`<div style="${ellipsis}">${WORDS}</div>
      <div style="${ellipsis}"><span>${WORDS}</span></div>
      <div style="width:100px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2">${WORDS} ${WORDS}</div>
      <div style="${ellipsis}">x <span style="display:inline-block">${WORDS}</span></div>
      <div style="${ellipsis}">x <span style="display:inline-flex;gap:4px"><i></i><span>${WORDS}</span></span></div>
      <div style="${ellipsis}">x <span style="display:inline-block"><div>${WORDS}</div></span></div>`, 390)).toEqual([])
    // Cut from below, which no ellipsis says, and an ellipsis box itself wider than the box round it.
    const found = await cutOff(`<div class="low" style="${ellipsis};height:8px">${WORDS}</div>
      <div class="round" style="width:50px;overflow:hidden"><div style="${ellipsis}">${WORDS}</div></div>
      <div class="outer" style="${ellipsis}"><div style="white-space:nowrap">${WORDS}</div></div>
      <div class="popover" style="${ellipsis}">x <span style="display:inline-block;position:relative">y<span style="position:absolute;left:0;top:0;white-space:nowrap">${WORDS}</span></span></div>
      <div class="unclamped" style="height:20px;line-height:20px;overflow:hidden;-webkit-line-clamp:2">one<br>two<br>three</div>
      <div class="flow" style="height:20px;line-height:20px;overflow:hidden;display:flow-root;-webkit-line-clamp:2">one<br>two<br>three</div>`, 390)
    // The block inside an ellipsis box draws no ellipsis, and nor does a line clamp without `-webkit-box`.
    expect(found.map(f => f!.split(' ')[0])).toEqual(['div.low', 'div.round', 'div.outer', 'div.popover', 'div.unclamped', 'div.flow'])
  })

  it('leaves out text hidden for screen readers, and text that is out of sight on purpose or can be scrolled to', { timeout: 90000 }, async () => {
    expect(await cutOff(`<style>body{overflow-x:hidden}.sr{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}</style><main>
      <span class="sr">${WORDS}</span>
      <span class="sr"><b>${WORDS}</b></span>
      <a href="#a" style="position:absolute;left:-9999px">Skip to content</a>
      <div style="width:100px;height:40px;text-indent:-9999px;overflow:hidden">Logo</div>
      <div style="height:0;overflow:hidden">${WORDS}</div>
      <div style="width:100px;overflow:hidden"><div style="overflow-x:auto;white-space:nowrap">${WORDS}</div></div>
      <div style="height:30px;overflow:hidden"><div style="height:30px;overflow:auto">one<br>two<br>three</div></div>
      <div style="height:10px;width:20px;overflow:hidden"><span style="position:absolute;white-space:nowrap">Out of its box</span></div>
      <div style="width:60px;overflow:hidden;white-space:pre-wrap">abc${' '.repeat(10)}</div>
      <p style="width:100px;overflow:hidden;white-space:nowrap;opacity:0">${WORDS}</p>
      <div style="width:100px;overflow:hidden;visibility:hidden;white-space:nowrap">${WORDS}</div>
      <h1 style="line-height:1;overflow:hidden">Trips gypsy</h1>
      </main>`, 390)).toEqual([])
  })
})
