// The browser half of the pictures: `drawing-board story-shot` and `drawing-board compare-pictures`. They need
// playwright-core (an optional peer dependency) and a Chromium, found as chromium.ts says.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, extname, join, resolve, sep } from 'node:path'

import type { Config } from './config.ts'
import type { Compared } from './compared.ts'
import { chosenChromium, fallbackChromium, noChromium, thisMachine, type ChromiumChoice, type Machine } from './chromium.ts'
import { changeNote, compareFile, CONTENT_TYPES, cropFile, GROUPS_FILE, groupSummary, pairPictures, storybookBase, STORY_READY, storyIds, storyUrl, storyVariants, type ChangedPair, type CompareOptions, type StoryShotOptions } from './pictures.ts'

/** What `launch` is told about the project: its `chromium` setting and the folder its relative paths start from. */
export type LaunchOptions = { chromium?: readonly string[]; root?: string; machine?: Machine }

/** The launch options a project's config gives: its `chromium` setting, from its folder. */
export const launchOptions = (config: Pick<Config, 'chromium' | 'root'>): LaunchOptions => ({ chromium: config.chromium, root: config.root })

/** playwright-core, or a refusal saying how to install it. */
const playwrightCore = async (): Promise<typeof import('playwright-core')> => {
  try {
    return await import('playwright-core')
  } catch {
    throw new Error('Pictures need playwright-core: npm install --save-dev playwright-core, and a Chromium (see "Which Chromium" in the drawing-board README).')
  }
}

/** playwright-core's refusal when its own browser build is not installed. */
const notInstalled = (error: unknown) => /Executable doesn't exist|browserType\.launch: .*(not found|ENOENT)/.test((error as Error).message ?? '')

/**
 * Which Chromium `launch` would start, without starting one: `path` undefined is playwright-core's own browser. Throws
 * the refusal `launch` would give when none is found. For `drawing-board browser`.
 */
export const whichChromium = async (options: LaunchOptions = {}): Promise<ChromiumChoice> => {
  const machine = options.machine ?? thisMachine()
  const root = options.root ?? process.cwd()
  const chosen = chosenChromium(machine, options.chromium, root)
  if (chosen !== undefined) return chosen
  const own = (await playwrightCore()).chromium.executablePath()
  if (own !== '' && machine.exists(own)) return { source: 'playwright-core' }
  const fallback = fallbackChromium(machine)
  if (fallback !== undefined) return fallback
  throw new Error(noChromium(machine, options.chromium ?? [], root, own))
}

/** Starts Chromium, found as "Which Chromium" in the README says: the variable, the setting, playwright-core's own, then the known places. */
export const launch = async (options: LaunchOptions = {}) => {
  const playwright = await playwrightCore()
  const machine = options.machine ?? thisMachine()
  const root = options.root ?? process.cwd()
  const chosen = chosenChromium(machine, options.chromium, root)
  if (chosen !== undefined) return playwright.chromium.launch({ executablePath: chosen.path! })
  try {
    return await playwright.chromium.launch()
  } catch (error) {
    if (!notInstalled(error)) throw error
    const fallback = fallbackChromium(machine)
    if (fallback === undefined) throw new Error(noChromium(machine, options.chromium ?? [], root, playwright.chromium.executablePath()))
    return playwright.chromium.launch({ executablePath: fallback.path! })
  }
}

/** Serves a folder on a free local port, refusing any path outside it; `pages` are HTML documents served from memory by path (`/story.html`), ahead of the folder. */
export const serve = (root: string, pages: Readonly<Record<string, string>> = {}): Promise<{ server: Server; base: string }> => {
  // A Storybook built for a path under a site (Vite's base, such as /storybook/) asks for its files there: serve them.
  const iframe = join(root, 'iframe.html')
  const prefix = existsSync(iframe) ? storybookBase(readFileSync(iframe, 'utf8')) : '/'
  const server = createServer((req, res) => {
    const asked = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    const url = prefix !== '/' && asked.startsWith(prefix) ? asked.slice(prefix.length - 1) : asked
    if (url in pages) return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pages[url])
    const path = resolve(join(root, url))
    if (path !== root && !path.startsWith(root + sep)) return void res.writeHead(403).end()
    if (!existsSync(path) || !statSync(path).isFile()) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': CONTENT_TYPES[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path))
  })
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })))
}

/** Pictures of one story from a built Storybook, in each variant; or, with --list, the story ids. */
export const storyShot = async (options: StoryShotOptions, browserOptions: LaunchOptions = {}): Promise<void> => {
  const dir = resolve(options.dir)
  if (!existsSync(join(dir, 'iframe.html'))) throw new Error(`${dir} is not a built Storybook (no iframe.html): build Storybook first`)
  if (options.list) return void console.log(storyIds(JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))).join('\n'))
  const { server, base } = await serve(dir)
  const browser = await launch(browserOptions)
  try {
    for (const v of storyVariants(options, resolve(options.out!))) {
      const page = await browser.newPage({ viewport: { width: v.width, height: 800 } })
      await page.goto(storyUrl(base, options.id!, v.theme), { waitUntil: 'networkidle' })
      await page.waitForSelector(`${STORY_READY}, .sb-errordisplay:visible`, { timeout: 15000 }).catch(() => {
        throw new Error(`story ${options.id} drew nothing in 15 s: is the id in the build? (--list)`)
      })
      if (await page.locator('.sb-errordisplay:visible').count()) throw new Error(`Storybook shows an error for ${options.id}: ${(await page.locator('.sb-errordisplay').first().innerText()).slice(0, 300)}`)
      await page.evaluate(() => document.fonts.ready)
      mkdirSync(dirname(v.out), { recursive: true })
      await page.screenshot({ path: v.out, fullPage: true })
      await page.close()
      console.log(`${options.id} -> ${v.out}`)
    }
  } finally {
    await browser.close()
    server.close()
  }
}

/**
 * Runs in the browser: the two pictures with what changed outlined in red, and how many regions on each side. The
 * rows are lined up first (the longest common run of identical rows), so a change that pushes the rest of a page down
 * outlines only the change, not everything below it; then each band of unmatched rows is outlined over the content it
 * holds, or across the whole width when its rows are all plain (a background colour that changed). Columns left of `fromX` (a sidebar that is the same on both sides) are left out.
 *
 * It also draws the crop: each run of unmatched rows, with the matched rows around it, before beside after at the
 * pictures' own size and without the outlines. `crop` is null when no row is unmatched.
 *
 * `change` says what changed without saying where: the two pictures' widths and right-hand edge colours, and, for each
 * run of unmatched rows, the pixels before and after of one box round what differs. It is null when `crop` is.
 */
const outlineChanges = async ([beforeUrl, afterUrl, fromX, leftLabel, rightLabel]: [string, string, number, string, string]) => {
  const load = (url: string) => new Promise<HTMLImageElement>(done => Object.assign(new Image(), { onload: (e: Event) => done(e.target as HTMLImageElement), src: url }))
  const draw = (img: HTMLImageElement) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    return { img, canvas, ctx, data: ctx.getImageData(0, 0, img.width, img.height) }
  }
  type Side = ReturnType<typeof draw>
  const a = draw(await load(beforeUrl))
  const b = draw(await load(afterUrl))
  const rowHashes = ({ data }: Side) => {
    const px = new Uint32Array(data.data.buffer)
    return Array.from({ length: data.height }, (_, y) => {
      let h = 2166136261
      for (let x = fromX; x < data.width; x++) h = Math.imul(h ^ px[y * data.width + x]!, 16777619)
      return h >>> 0
    })
  }
  const ha = rowHashes(a)
  const hb = rowHashes(b)
  const n = ha.length
  const m = hb.length
  const table = new Uint16Array((n + 1) * (m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i * (m + 1) + j] = ha[i] === hb[j] ? table[(i + 1) * (m + 1) + j + 1]! + 1 : Math.max(table[(i + 1) * (m + 1) + j]!, table[i * (m + 1) + j + 1]!)
  const changedA = new Array<boolean>(n).fill(true)
  const changedB = new Array<boolean>(m).fill(true)
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (ha[i] === hb[j]) {
      changedA[i] = changedB[j] = false
      i++
      j++
    } else if (table[(i + 1) * (m + 1) + j]! >= table[i * (m + 1) + j + 1]!) i++
    else j++
  }
  // Over rows `from` to `to`, the columns that hold anything but the row's own background (its right-hand edge).
  const columns = ({ data: { data, width } }: Side, from: number, to: number): [number, number] => {
    const px = new Uint32Array(data.buffer)
    let left = width
    let right = -1
    for (let r = from; r <= to; r++)
      for (let x = fromX; x < width; x++)
        if (px[r * width + x] !== px[r * width + width - 1]) {
          left = Math.min(left, x)
          right = Math.max(right, x)
        }
    // Plain rows hold no such column, and are still a change: take the whole width.
    return right < left ? [fromX, width - 1] : [left, right]
  }
  const outline = (side: Side, changed: boolean[]) => {
    const { width, height } = side.data
    const regions: [number, number, number, number][] = []
    for (let y = 0; y < height; ) {
      if (!changed[y]) {
        y++
        continue
      }
      let end = y
      let gap = 0
      for (let k = y; k < height && gap <= 8; k++) {
        if (changed[k]) {
          end = k
          gap = 0
        } else gap++
      }
      const [left, right] = columns(side, y, end)
      regions.push([Math.max(0, left - 4), Math.max(0, y - 4), Math.min(width, right + 5), Math.min(height, end + 5)])
      y = end + 1
    }
    side.ctx.lineWidth = 2
    for (const [x0, y0, x1, y1] of regions) {
      side.ctx.fillStyle = 'rgba(255,40,40,0.10)'
      side.ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
      side.ctx.strokeStyle = '#ff2828'
      side.ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)
    }
    return regions.length
  }
  // The first and last column from `fromX` where `count` rows from `a0` before and `b0` after differ; null when none does.
  const differing = (a0: number, b0: number, count: number): [number, number] | null => {
    const [pa, pb] = [new Uint32Array(a.data.data.buffer), new Uint32Array(b.data.data.buffer)]
    let left = Infinity
    let right = -1
    for (let r = 0; r < count; r++)
      for (let x = fromX; x < Math.min(a.data.width, b.data.width); x++)
        if (pa[(a0 + r) * a.data.width + x] !== pb[(b0 + r) * b.data.width + x]) {
          left = Math.min(left, x)
          right = Math.max(right, x)
        }
    return right < 0 ? null : [left, right]
  }
  // The colour counted most often; undefined when nothing was counted.
  const commonest = (counts: Map<number, number>) => [...counts].sort((p, q) => q[1] - p[1])[0]?.[0]
  // The colour most of the unchanged rows are: the page's background; undefined when no row is unchanged.
  const background = (side: Side, changed: boolean[]) => {
    const px = new Uint32Array(side.data.data.buffer)
    const counts = new Map<number, number>()
    for (let y = 0; y < side.data.height; y++) if (!changed[y]) for (let x = fromX; x < side.data.width; x++) counts.set(px[y * side.data.width + x]!, (counts.get(px[y * side.data.width + x]!) ?? 0) + 1)
    return commonest(counts)
  }
  // The first and last column from `fromX` where rows `from` to `to` are not the page's background; null when none is.
  const painted = ({ data: { data, width } }: Side, from: number, to: number, colour: number | undefined): [number, number] | null => {
    const px = new Uint32Array(data.buffer)
    let left = Infinity
    let right = -1
    for (let r = from; r <= to; r++)
      for (let x = fromX; x < width; x++)
        if (px[r * width + x] !== colour) {
          left = Math.min(left, x)
          right = Math.max(right, x)
        }
    return right < 0 ? null : [left, right]
  }
  // The runs of unmatched rows, as rows [a0, a1) before and [b0, b1) after; matched rows step both sides together.
  type Run = { a0: number; a1: number; b0: number; b1: number }
  const unmatched: Run[] = []
  for (let i = 0, j = 0; i < n || j < m; ) {
    if (!(i < n && changedA[i]) && !(j < m && changedB[j])) {
      i++
      j++
      continue
    }
    const [a0, b0] = [i, j]
    while (i < n && changedA[i]) i++
    while (j < m && changedB[j]) j++
    unmatched.push({ a0, a1: i, b0, b1: j })
  }
  const describeChange = () => {
    if (unmatched.length === 0) return null
    // The colour most of the right-hand column is: the page's background, which tells one theme from another.
    const edge = ({ data: { data, width, height } }: Side) => {
      const px = new Uint32Array(data.buffer)
      const counts = new Map<number, number>()
      for (let y = 0; y < height; y++) counts.set(px[y * width + width - 1]!, (counts.get(px[y * width + width - 1]!) ?? 0) + 1)
      return commonest(counts)!
    }
    const [edgeA, edgeB] = [edge(a), edge(b)]
    const parts = unmatched.map(({ a0, a1, b0, b1 }) => {
      // Rows that line up one to one differ only where their pixels do, so what is beside the change is left out. Added
      // or removed rows have nothing to differ from: take all that is not the page's background.
      const lined = a1 - a0 === b1 - b0 && a.data.width === b.data.width
      const held = [
        differing(a0, b0, Math.min(a1 - a0, b1 - b0)),
        lined ? null : painted(a, a0, a1 - 1, edgeA),
        lined ? null : painted(b, b0, b1 - 1, edgeB),
      ].filter(c => c !== null)
      const left = held.length > 0 ? Math.min(...held.map(c => c[0])) : fromX
      const width = (held.length > 0 ? Math.max(...held.map(c => c[1])) : Math.max(a.data.width, b.data.width) - 1) + 1 - left
      const box = ({ img }: Side, y: number, height: number) => {
        const canvas = Object.assign(document.createElement('canvas'), { width, height })
        canvas.getContext('2d')!.drawImage(img, -left, -y)
        return canvas.toDataURL()
      }
      return [width, a1 - a0, b1 - b0, box(a, a0, a1 - a0), box(b, b0, b1 - b0)]
    })
    return JSON.stringify([a.data.width, b.data.width, edgeA, edgeB, parts])
  }
  const drawCrop = () => {
    const CONTEXT = 40
    const runs: Run[] = []
    for (const run of unmatched) {
      const last = runs[runs.length - 1]
      // Runs whose context would overlap are shown as one.
      if (last !== undefined && run.a0 - last.a1 <= 2 * CONTEXT) Object.assign(last, { a1: run.a1, b1: run.b1 })
      else runs.push({ ...run })
    }
    if (runs.length === 0) return null
    const [pageA, pageB] = [background(a, changedA), background(b, changedB)]
    const parts = runs.map(({ a0, a1, b0, b1 }) => {
      // The same columns on both sides: what either side holds in its changed rows. A block reaching the right-hand edge
      // passes for that row's background, so also what is not the page's background (an inserted block) and where the two
      // differ row for row (a block turned into the page's background).
      const held = [
        a1 > a0 ? columns(a, a0, a1 - 1) : null,
        b1 > b0 ? columns(b, b0, b1 - 1) : null,
        painted(a, a0, a1 - 1, pageA),
        painted(b, b0, b1 - 1, pageB),
        differing(a0, b0, Math.min(a1 - a0, b1 - b0)),
      ].filter(c => c !== null)
      const x = Math.max(0, Math.min(...held.map(c => c[0])) - CONTEXT)
      const width = Math.max(...held.map(c => c[1])) + 1 + CONTEXT - x
      const rows = (side: Side, from: number, to: number) => {
        const y = Math.max(0, from - CONTEXT)
        const w = Math.max(0, Math.min(side.img.width, x + width) - x)
        return { img: side.img, x, y, width: w, height: Math.min(side.img.height, to + CONTEXT) - y }
      }
      return [rows(a, a0, a1), rows(b, b0, b1)] as const
    })
    const [BANNER, GAP] = [28, 16]
    // Wide enough for its banner, however narrow the change.
    const column = Math.max(240, ...parts.flat().map(p => p.width))
    const canvas = Object.assign(document.createElement('canvas'), { width: 2 * column + GAP, height: BANNER + parts.reduce((sum, [p, q]) => sum + Math.max(p.height, q.height) + GAP, -GAP) })
    const ctx = canvas.getContext('2d')!
    // Magenta between the parts, so where one ends is not mistaken for the page.
    ctx.fillStyle = '#d61f9c'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    for (const [x, colour, label] of [[0, '#8a8f98', leftLabel], [column + GAP, '#1f7a4d', rightLabel]] as const) {
      ctx.fillStyle = colour
      ctx.fillRect(x, 0, column, BANNER)
      ctx.fillStyle = '#fff'
      ctx.font = '600 13px system-ui'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, x + 10, BANNER / 2, column - 20)
    }
    let top = BANNER
    for (const [p, q] of parts) {
      const height = Math.max(p.height, q.height)
      for (const [x, part] of [[0, p], [column + GAP, q]] as const) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(x, top, column, height)
        if (part.width > 0 && part.height > 0) ctx.drawImage(part.img, part.x, part.y, part.width, part.height, x, top, part.width, part.height)
      }
      top += height + GAP
    }
    return canvas.toDataURL()
  }
  const change = describeChange()
  const crop = drawCrop()
  const regionsBefore = outline(a, changedA)
  const regionsAfter = outline(b, changedB)
  // Pixel for pixel over the whole picture, `fromX` or not: the outlines can miss a change of a plain colour.
  const [pa, pb] = [new Uint32Array(a.data.data.buffer), new Uint32Array(b.data.data.buffer)]
  const same = a.data.width === b.data.width && a.data.height === b.data.height && pa.every((px, i) => px === pb[i])
  return { before: a.canvas.toDataURL(), after: b.canvas.toDataURL(), regionsBefore, regionsAfter, identical: same, crop, change }
}

/**
 * Each picture in both folders, before beside after under banners, with what changed outlined, and a crop of the changes under `crops/`; returns the regions found per picture, and tells `onPair` whether each pair is identical.
 * A pair that is identical gets no image (one an earlier run left is removed) and no line of its own: they are counted in the last line.
 * The changed pairs are listed by group in `groups.txt` (`groupSummary`); with none changed there is no such file.
 */
export const comparePictures = async (options: CompareOptions, browserOptions: LaunchOptions = {}, onPair?: (pair: Compared) => void): Promise<Record<string, number>> => {
  const [before, after, out] = [options.before, options.after, options.out].map(p => resolve(p)) as [string, string, string]
  const image = (path: string) => `data:image/png;base64,${readFileSync(path).toString('base64')}`
  const banner = (colour: string, text: string) => `<div style="background:${colour};color:#fff;font:600 13px system-ui;padding:6px 10px">${text}</div>`
  const column = (colour: string, text: string, url: string) => `<div style="width:1100px;flex:none">${banner(colour, text)}<img style="max-width:100%;display:block;border:1px solid #ccc" src="${url}"></div>`
  mkdirSync(out, { recursive: true })
  // No summary of an earlier run outlives this one.
  rmSync(join(out, GROUPS_FILE), { force: true })
  const found: Record<string, number> = {}
  const changed: ChangedPair[] = []
  let same = 0
  const browser = await launch(browserOptions)
  try {
    for (const name of pairPictures(readdirSync(before), readdirSync(after))) {
      const picture = name.replace(/\.png$/, '')
      const tab = await browser.newPage({ viewport: { width: 2250, height: 700 } })
      await tab.setContent('<body></body>')
      const marked = await tab.evaluate(outlineChanges, [image(join(before, name)), image(join(after, name)), options.fromX, `${options.left} · ${picture}`, `${options.right} · ${picture}`] as [string, string, number, string, string])
      const file = join(out, compareFile(name))
      if (marked.identical) rmSync(file, { force: true })
      else {
        await tab.setContent(`<body style="margin:0;background:#fff"><div style="display:flex;gap:16px;padding:8px;align-items:flex-start">${column('#8a8f98', `${options.left} · ${picture}`, marked.before)}${column('#1f7a4d', `${options.right} · ${picture} · ${changeNote(marked.regionsAfter)}`, marked.after)}</div></body>`)
        await tab.screenshot({ path: file, fullPage: true })
      }
      await tab.close()
      // No crop of an earlier run outlives this one.
      const crop = join(out, cropFile(name))
      rmSync(crop, { force: true })
      if (marked.crop !== null) {
        mkdirSync(dirname(crop), { recursive: true })
        writeFileSync(crop, Buffer.from(marked.crop.slice(marked.crop.indexOf(',') + 1), 'base64'))
      }
      found[name] = marked.regionsBefore + marked.regionsAfter
      onPair?.({ name: picture, identical: marked.identical, after: join(after, name) })
      if (marked.identical) same++
      else {
        changed.push({ name: picture, change: marked.change === null ? null : createHash('sha256').update(marked.change).digest('hex') })
        const where = marked.crop !== null ? `, cropped in ${cropFile(name)}` : ', but the pixels differ: open the full image'
        console.log(`${compareFile(name)}: ${changeNote(marked.regionsBefore + marked.regionsAfter)}${where}`)
      }
    }
    const summary = groupSummary(changed)
    if (summary !== '') {
      writeFileSync(join(out, GROUPS_FILE), summary)
      console.log(`${GROUPS_FILE}: ${summary.slice(0, summary.indexOf('\n'))}`)
    }
    console.log(`${same} identical picture${same === 1 ? '' : 's'}: no before/after image written`)
  } finally {
    await browser.close()
  }
  return found
}
