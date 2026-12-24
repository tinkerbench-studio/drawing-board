// `drawing-board render-check`: draws each named board's committed copy and its stories at a desktop width and at 390 px
// and measures what can be measured: sideways scroll and small targets here, contrast and labels with axe-core. A render
// that fails is reported as not checked. What is asked and printed is in render-check.ts.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

import type { Config } from './config.ts'
import { loadHooks } from './hooks.ts'
import { launch, launchOptions, serve } from './pictures-run.ts'
import { STORY_READY, storyUrl } from './pictures.ts'
import { project } from './project.ts'
import { DESKTOP_WIDTH, MIN_TARGET, oneLine, PHONE_WIDTH, renderReport, RenderCheckError, type RenderFinding, type Render, type RenderCheckOptions } from './render-check.ts'
import { openHookedStory, pickStory, storybookEntries, type IndexEntry, type StorySide } from './story-side.ts'

/** The axe-core rules run: contrast, and every rule that asks a control for a name. */
export const AXE_RULES = ['color-contrast', 'label', 'button-name', 'input-button-name', 'input-image-alt', 'link-name', 'select-name', 'summary-name', 'area-alt', 'aria-command-name', 'aria-input-field-name', 'aria-toggle-field-name', 'aria-tab-name', 'aria-treeitem-name']

type Browser = Awaited<ReturnType<typeof launch>>

type Target = { url: string; subject: string; story: boolean; ready?: string }

/** Runs in the browser, after axe-core is added to the page. */
const measure = async ({ min, rules }: { min: number; rules: string[] }): Promise<RenderFinding[]> => {
  const short = (text: string) => {
    const flat = text.replace(/\s+/g, ' ').trim()
    return flat.length > 40 ? `${flat.slice(0, 39)}…` : flat
  }
  const describe = (el: Element) => {
    const id = el.id ? `#${el.id}` : [...el.classList].slice(0, 2).map(c => `.${c}`).join('')
    const said = short(el.getAttribute('aria-label') || el.textContent || el.getAttribute('alt') || el.getAttribute('name') || '')
    return `${el.tagName.toLowerCase()}${id}${said ? ` ${JSON.stringify(said)}` : ''}`
  }
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect()
    // 1px or less is how text is hidden from sight but kept for screen readers; nobody can aim at it.
    return r.width > 1 && r.height > 1 && r.right + window.scrollX > 0 && r.bottom + window.scrollY > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  }
  // Every element of the body, those inside open shadow roots too.
  const within = (scope: ParentNode): Element[] => [...scope.querySelectorAll('*')].flatMap(el => [el, ...(el.shadowRoot ? within(el.shadowRoot) : [])])
  const elements = within(document.body)
  const above = (el: Element) => el.parentElement ?? (el.getRootNode() as Partial<ShadowRoot>).host ?? null
  const findings: RenderFinding[] = []

  const root = document.documentElement
  const stopped = [root, document.body].some(el => /hidden|clip/.test(getComputedStyle(el).overflowX))
  if (!stopped && root.scrollWidth > root.clientWidth + 1) {
    let widest: Element | undefined
    let right = root.clientWidth + 1
    for (const el of elements) {
      if (!shown(el)) continue
      let clipped = false
      for (let up = above(el); up && up !== document.body; up = above(up)) if (getComputedStyle(up).overflowX !== 'visible') clipped = true
      const edge = el.getBoundingClientRect().right + window.scrollX
      if (!clipped && edge > right) [widest, right] = [el, edge]
    }
    findings.push({ kind: 'scroll', detail: `the page is ${root.scrollWidth}px wide; widest: ${widest ? describe(widest) : 'the page itself'}` })
  }

  const controls = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [onclick], ' + ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'combobox', 'slider', 'textbox'].map(role => `[role=${role}]`).join(', ')
  for (const el of elements) {
    if (!el.matches(controls) || el.matches(':disabled, [aria-disabled=true]')) continue
    // A link in a line of text is as tall as the line, and is not held to the size (WCAG 2.5.5's inline exception).
    if (el.matches('a, [role=link]') && getComputedStyle(el).display === 'inline' && [...(el.parentNode?.childNodes ?? [])].some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== '')) continue
    // A control's label is part of its target.
    const boxes = [el, ...((el as HTMLInputElement).labels ?? [])].filter(shown).map(part => part.getBoundingClientRect())
    if (boxes.length === 0 || boxes.some(r => r.width >= min - 0.5 && r.height >= min - 0.5)) continue
    const largest = boxes.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a))
    findings.push({ kind: 'target', detail: `${describe(el)} is ${Math.round(largest.width)}×${Math.round(largest.height)}` })
  }

  type Node_ = { target: unknown[]; any: { data?: { contrastRatio?: number; expectedContrastRatio?: string; messageKey?: string } }[] }
  type Result = { id: string; help: string; nodes: Node_[] }
  const axe = (window as unknown as { axe: { run: (context: Document, options: object) => Promise<{ violations: Result[]; incomplete: Result[] }> } }).axe
  const results = await axe.run(document, { runOnly: { type: 'rule', values: rules }, resultTypes: ['violations', 'incomplete'] })
  const named = (node: Node_) => {
    const [selector] = node.target
    const el = node.target.length === 1 && typeof selector === 'string' ? document.querySelector(selector) : null
    return el ? describe(el) : short(node.target.flat().join(' '))
  }
  for (const [list, failed] of [[results.violations, true], [results.incomplete, false]] as const)
    for (const result of list)
      for (const node of result.nodes) {
        const contrast = result.id === 'color-contrast'
        const data = node.any[0]?.data
        if (!failed) findings.push({ kind: 'unmeasured', detail: `${contrast ? 'contrast' : 'label'} of ${named(node)}${data?.messageKey ? ` (${data.messageKey})` : ''}` })
        else if (contrast) findings.push({ kind: 'contrast', detail: `${named(node)} is ${data?.contrastRatio}:1, needs ${data?.expectedContrastRatio}` })
        else findings.push({ kind: 'label', detail: `${named(node)} (${result.help})` })
      }
  return findings
}

/** Runs in the browser: whether anything is to be seen on the page. */
const drawn = () => {
  const within = (scope: ParentNode): Element[] => [...scope.querySelectorAll('*')].flatMap(el => [el, ...(el.shadowRoot ? within(el.shadowRoot) : [])])
  return within(document.body).some(el => {
    const r = el.getBoundingClientRect()
    const content = el.matches('img, svg, canvas, video, input, select, textarea, button') || [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== '')
    const styled = getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)' || getComputedStyle(el).borderStyle !== 'none'
    return (content || styled) && r.width > 0 && r.height > 0 && el.checkVisibility({ checkVisibilityCSS: true })
  })
}

/** `work`, or a failure after `timeout`: a page whose script never lets go would otherwise hang the command. */
const inTime = async <T>(work: Promise<T>, timeout: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([work, new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error(`the page did not answer in ${timeout / 1000} s`)), timeout)))])
  } finally {
    clearTimeout(timer)
  }
}

/** One render: the page at `width`, measured; or why it could not be. */
const render = async (browser: Browser, target: Target, width: number, axe: string, timeout: number): Promise<Render> => {
  const { subject } = target
  let page: Awaited<ReturnType<Browser['newPage']>> | undefined
  try {
    page = await browser.newPage({ viewport: { width, height: 800 } })
    const errors: string[] = []
    const origin = new URL(target.url).origin
    page.on('pageerror', error => errors.push(`a script error: ${error.message}`))
    page.on('response', response => {
      if (response.status() >= 400 && response.url().startsWith(origin) && ['script', 'stylesheet'].includes(response.request().resourceType())) errors.push(`HTTP ${response.status()} for ${new URL(response.url()).pathname}`)
    })
    await page.goto(target.url, { waitUntil: 'networkidle', timeout })
    if (target.story) {
      await page.waitForSelector(`${target.ready}, .sb-errordisplay:visible`, { timeout }).catch(() => {
        throw new Error(errors[0] ?? `nothing was drawn in ${timeout / 1000} s`)
      })
      if (await page.locator('.sb-errordisplay:visible').count()) throw new Error(`Storybook shows an error: ${await page.locator('.sb-errordisplay').first().innerText()}`)
    }
    await page.waitForFunction(drawn, undefined, { timeout }).catch(() => {
      throw new Error(errors[0] ?? `nothing was drawn in ${timeout / 1000} s`)
    })
    await inTime(page.evaluate(() => document.fonts.ready.then(() => true)), timeout)
    if (errors.length > 0) throw new Error(errors[0])
    await page.addScriptTag({ content: axe })
    return { subject, width, findings: await inTime(page.evaluate(measure, { min: MIN_TARGET, rules: AXE_RULES }), timeout) }
  } catch (error) {
    return { subject, width, reason: oneLine((error as Error).message.split('\nCall log:')[0]!, 300) }
  } finally {
    // A browser that has gone cannot close its page either; what was measured before it went is kept.
    await page?.close().catch(() => {})
  }
}

/** The stories of a built Storybook, refused with the reason when the build is missing or cannot be read. */
const builtEntries = (storybook: string): IndexEntry[] => {
  for (const file of ['index.json', 'iframe.html']) if (!existsSync(join(storybook, file))) throw new RenderCheckError(`${storybook} is not a built Storybook (no ${file}): build Storybook first, or name the build with --storybook.`)
  try {
    return storybookEntries(storybook)
  } catch (error) {
    throw new RenderCheckError(`${join(storybook, 'index.json')} cannot be read (${oneLine((error as Error).message)}): build Storybook again.`)
  }
}

/**
 * Checks the named boards and their stories: every story with the title a board's map entry names (in each of the
 * project's themes, or the one asked for), or the page the `storyPage()` hook draws. Refuses, before drawing anything, a
 * board the snapshot does not have and a Storybook build that is needed and not there. `passed` is false when anything
 * was found or not checked.
 */
export const renderCheck = async (config: Config, options: RenderCheckOptions & { timeout?: number }): Promise<{ report: string; passed: boolean }> => {
  const canvas = project(config)
  const boardsDir = resolve(options.boardsDir ?? canvas.file('boards'))
  const map = canvas.map()
  const known = new Set([...Object.keys(map), ...canvas.metas().map(m => m.file), ...canvas.copies()])
  const unknown = options.boards.filter(board => !known.has(board))
  if (unknown.length > 0) throw new RenderCheckError(`No board ${unknown.map(b => `"${oneLine(b)}"`).join(', ')} in the snapshot (${canvas.file('boards')}): name board files, such as Ticket.dc.html; drawing-board find <words> finds them.`)

  const widths = [options.width ?? DESKTOP_WIDTH, PHONE_WIDTH]
  const themes: (string | undefined)[] = options.theme !== undefined ? [options.theme] : config.themes.length > 0 ? config.themes : [undefined]
  const storybook = resolve(options.storybook ?? config.storybook)
  const hooks = await loadHooks(config)
  const renders: Render[] = []
  const notes: string[] = []
  const notChecked = (subject: string, reason: string) => renders.push(...widths.map(width => ({ subject, width, reason })))

  const hooked: { board: string; side: StorySide }[] = []
  const built: { id: string; theme: string | undefined }[] = []
  let entries: IndexEntry[] | undefined
  let server: Awaited<ReturnType<typeof serve>> | undefined
  let boards: Awaited<ReturnType<typeof serve>> | undefined
  let browser: Browser | undefined
  try {
    for (const board of options.boards) {
      const entry = map[board]
      if (entry === undefined) notChecked(`the story of ${board}`, 'the board has no map entry, so its story is not known')
      else if (entry.story === undefined) notes.push(`${board}: no story to check (mapped none: ${String(entry.none)}).`)
      else {
        let side: StorySide | undefined
        try {
          side = await openHookedStory(config, hooks, board)
        } catch (error) {
          notChecked(`the story of ${board}`, `the storyPage() hook failed: ${(error as Error).message}`)
          continue
        }
        if (side !== undefined) {
          hooked.push({ board, side })
          continue
        }
        entries ??= builtEntries(storybook)
        const titled = entries.filter(e => e.type !== 'docs' && e.title === entry.story)
        try {
          pickStory(entries, entry.story, typeof entry.page === 'string' ? entry.page : undefined)
        } catch (error) {
          notChecked(`the story of ${board}`, (error as Error).message)
        }
        for (const { id } of titled) for (const theme of themes) if (!built.some(s => s.id === id && s.theme === theme)) built.push({ id, theme })
      }
    }

    const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
    boards = await serve(boardsDir)
    if (built.length > 0) server = await serve(storybook)
    browser = await launch(launchOptions(config))
    const targets: (Target | { subject: string; reason: string })[] = [
      ...options.boards.map(board => (existsSync(join(boardsDir, board)) ? { subject: board, url: `${boards!.base}/${encodeURIComponent(board)}`, story: false } : { subject: board, reason: `no copy in ${boardsDir}: map it to a story and refresh the snapshot, or pass --boards-dir` })),
      ...hooked.map(({ board, side }) => ({ subject: `the story of ${board}`, url: side.url, story: true, ready: side.ready })),
      ...built.map(({ id, theme }) => {
        const subject = `story ${id}${theme === undefined ? '' : ` (${theme})`}`
        try {
          return { subject, url: storyUrl(server!.base, id, theme), story: true, ready: STORY_READY }
        } catch (error) {
          return { subject, reason: (error as Error).message }
        }
      }),
    ]
    for (const target of targets) {
      if ('reason' in target) notChecked(target.subject, target.reason)
      else for (const width of widths) renders.push(await render(browser, target, width, axe, options.timeout ?? 15000))
    }
  } finally {
    await browser?.close()
    boards?.server.close()
    server?.server.close()
    for (const { side } of hooked) side.close()
  }
  return renderReport(renders, notes)
}
