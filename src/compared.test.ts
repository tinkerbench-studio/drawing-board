// required-pictures' `unchanged`: what compare-pictures found the same. The first tests give recordComparisons the
// pairs themselves; the last runs both commands on real pictures, and needs a Chromium as pictures-run.test.ts does.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { forgetComparison, markUnchanged, recordComparisons } from './compared.ts'
import { parseConfig } from './config.ts'
import { requiredPictures } from './required-pictures.ts'

const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), text)
}
const pages = { home: ['src/Home.tsx'] }
const CONFIG = '{"themes":["dark"]}'

/** A project: the Card story and the Home page use style.ts through Card, the preview loads theme.css, and the Plain story imports nothing. */
const project = () => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-compared-'))
  write(dir, '.drawing-board', CONFIG)
  write(dir, 'package-lock.json', '{}')
  write(dir, 'src/style.ts', 'export const STYLE = 1')
  write(dir, 'src/Card.tsx', "import { STYLE } from './style'\nexport const Card = STYLE")
  write(dir, 'src/Card.stories.tsx', "import { Card } from './Card'\nexport default { title: 'UI/Card' }")
  write(dir, 'src/Plain.stories.tsx', "export default { title: 'UI/Plain' }")
  write(dir, 'src/Home.tsx', "import { Card } from './Card'\nexport const Home = Card")
  write(dir, 'apps/web/.storybook/preview.ts', "import './theme.css'")
  write(dir, 'apps/web/.storybook/theme.css', 'body {}')
  write(dir, 'after.png', 'a picture')
  // The picture is taken after every file was last written.
  utimesSync(join(dir, 'after.png'), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000))
  return dir
}

const CHANGED = ['src/style.ts', 'src/Plain.stories.tsx']
const compare = (dir: string, names: string[], identical = true) => recordComparisons(parseConfig(CONFIG, dir), names.map(name => ({ name, identical, after: join(dir, 'after.png') })), pages)
const unchanged = (dir: string) => {
  const config = parseConfig(CONFIG, dir)
  return markUnchanged(config, requiredPictures(config, CHANGED, pages), pages).required.filter(r => r.unchanged).map(r => r.name)
}
const ALL = ['story-ui-card-dark', 'story-ui-card-phone', 'story-ui-plain-dark', 'story-ui-plain-phone', 'home-dark', 'home-phone']

describe('unchanged pictures', () => {
  it('marks each picture compared the same, and only those', () => {
    const dir = project()
    expect(compare(dir, ['story-ui-card-dark', 'home-phone', 'not-a-view'])).toEqual([])
    const config = parseConfig(CONFIG, dir)
    const out = markUnchanged(config, requiredPictures(config, CHANGED, pages), pages)
    expect(out.required).toContainEqual({ for: 'ui-card', name: 'story-ui-card-dark', unchanged: true })
    expect(out.required).toContainEqual({ for: 'home', name: 'home-phone', unchanged: true })
    expect(out.required).toContainEqual({ for: 'ui-card', name: 'story-ui-card-phone' })
    expect(out.required.map(r => r.name)).toEqual(ALL)
    expect(unchanged(dir)).toEqual(['story-ui-card-dark', 'home-phone'])
  })

  it('marks nothing that was not compared, or that a later comparison found different or has forgotten', () => {
    const dir = project()
    expect(unchanged(dir)).toEqual([])
    compare(dir, ALL, false)
    expect(unchanged(dir)).toEqual([])
    compare(dir, ALL)
    compare(dir, ['story-ui-card-dark'], false)
    forgetComparison(dir, 'home-dark')
    expect(unchanged(dir)).toEqual(['story-ui-card-phone', 'story-ui-plain-dark', 'story-ui-plain-phone', 'home-phone'])
  })

  const cardAndHome = ['story-ui-plain-dark', 'story-ui-plain-phone']
  const stories = ['home-dark', 'home-phone']
  it.each<[string, (dir: string) => void, string[]]>([
    ['a file imported through another', dir => write(dir, 'src/style.ts', 'export const STYLE = 2'), cardAndHome],
    ['a story file', dir => write(dir, 'src/Plain.stories.tsx', "export default { title: 'UI/Plain' } // 2"), ['story-ui-card-dark', 'story-ui-card-phone', 'home-dark', 'home-phone']],
    ['what the Storybook preview imports', dir => write(dir, 'apps/web/.storybook/theme.css', 'body { color: red }'), stories],
    ['a new file in .storybook', dir => write(dir, 'apps/web/.storybook/preview-head.html', '<style></style>'), stories],
    ['the lockfile', dir => write(dir, 'package-lock.json', '{ "v": 2 }'), []],
  ])('no longer marks a view after an edit to %s', (_, edit, still) => {
    const dir = project()
    compare(dir, ALL)
    expect(unchanged(dir)).toEqual(ALL)
    edit(dir)
    expect(unchanged(dir)).toEqual(still)
  })

  it('counts the hooks module, which draws the pages, and what it imports', () => {
    const dir = project()
    write(dir, '.drawing-board', '{"themes":["dark"],"hooks":"hooks.mjs"}')
    write(dir, 'hooks.mjs', "import './src/page.css'")
    write(dir, 'src/page.css', 'body {}')
    utimesSync(join(dir, 'after.png'), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000))
    const config = parseConfig('{"themes":["dark"],"hooks":"hooks.mjs"}', dir)
    recordComparisons(config, ['home-dark', 'story-ui-card-dark'].map(name => ({ name, identical: true, after: join(dir, 'after.png') })), pages)
    const marked = () => markUnchanged(config, requiredPictures(config, CHANGED, pages), pages).required.filter(r => r.unchanged).map(r => r.name)
    expect(marked()).toEqual(['story-ui-card-dark', 'home-dark'])
    write(dir, 'src/page.css', 'body { color: red }')
    expect(marked()).toEqual(['story-ui-card-dark'])
  })

  it('counts every story file that shares a title, and package.json', () => {
    const dir = project()
    write(dir, 'src/Also.stories.tsx', "export default { title: 'UI/Plain' }")
    utimesSync(join(dir, 'after.png'), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000))
    compare(dir, ['story-ui-plain-dark'])
    expect(unchanged(dir)).toContain('story-ui-plain-dark')
    write(dir, 'src/Also.stories.tsx', "export default { title: 'UI/Plain' } // 2")
    expect(unchanged(dir)).toEqual([])
    write(dir, 'package.json', '{}')
    utimesSync(join(dir, 'after.png'), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000))
    compare(dir, ['home-dark'])
    expect(unchanged(dir)).toEqual(['home-dark'])
    write(dir, 'package.json', '{ "v": 2 }')
    expect(unchanged(dir)).toEqual([])
  })

  it('does not keep a comparison whose after picture is older than a file it is drawn from', () => {
    const dir = project()
    compare(dir, ALL)
    utimesSync(join(dir, 'src/style.ts'), new Date(Date.now() + 120_000), new Date(Date.now() + 120_000))
    expect(compare(dir, ['story-ui-card-dark', 'story-ui-plain-dark'])).toEqual(['story-ui-card-dark'])
    expect(unchanged(dir)).not.toContain('story-ui-card-dark')
    expect(unchanged(dir)).toContain('story-ui-plain-dark')
  })
})

const chromium = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH

describe.skipIf(chromium === undefined)('compare-pictures then required-pictures', () => {
  /** A 200×100 picture of each page, named after it. */
  const shoot = async (dir: string, pictures: Record<string, string>, height = 100) => {
    mkdirSync(dir, { recursive: true })
    const { chromium: browser } = await import('playwright-core')
    const b = await browser.launch({ executablePath: chromium! })
    try {
      const page = await b.newPage({ viewport: { width: 200, height } })
      for (const [name, html] of Object.entries(pictures)) {
        await page.setContent(html)
        await page.screenshot({ path: join(dir, `${name}.png`) })
      }
    } finally {
      await b.close()
    }
  }
  const run = (cwd: string, args: string[], input = '') => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', input })

  it('marks the identical pair, not one that differs only left of --from-x or only in a plain background colour', { timeout: 60000 }, async () => {
    const dir = project()
    write(dir, '.drawing-board', '{"themes":["dark"],"hooks":"hooks.mjs"}')
    write(dir, 'hooks.mjs', "export const pageSources = () => ({ home: ['src/Home.tsx'] })")
    const body = (colour: string) => `<body style="margin:0"><div style="width:50px;height:100px;background:${colour}"></div>`
    const plain = (colour: string) => `<body style="background:${colour}">`
    await shoot(join(dir, 'before'), { 'story-ui-card-dark': body('#000'), 'home-dark': body('#000'), 'home-phone': plain('#fff') })
    await shoot(join(dir, 'after'), { 'story-ui-card-dark': body('#000'), 'home-dark': body('#00f'), 'home-phone': plain('#ddd') })
    // A picture that only grew: every pixel it shares with the one before is the same.
    await shoot(join(dir, 'before'), { 'story-ui-plain-dark': body('#000') })
    await shoot(join(dir, 'after'), { 'story-ui-plain-dark': body('#000') }, 120)
    write(dir, 'blocked.txt', 'a file, so no folder can be made under it')
    const compared = run(dir, ['compare-pictures', 'before', 'after', 'out', '--from-x', '60'])
    expect(compared.stderr).toBe('')
    expect(compared.status).toBe(0)
    // The identical pair has no image and no line: it is only counted. The others each have both.
    expect(readdirSync(join(dir, 'out')).sort()).toEqual(['crops', 'groups.txt', 'home-dark-before-after.png', 'home-phone-before-after.png', 'story-ui-plain-dark-before-after.png'])
    expect(compared.stdout).not.toContain('story-ui-card-dark')
    expect(compared.stdout).toContain('1 identical picture: no before/after image written')
    const required = () => JSON.parse(run(dir, ['required-pictures'], CHANGED.join('\n')).stdout).required as { name: string; unchanged?: true }[]
    expect(required().filter(r => r.unchanged).map(r => r.name)).toEqual(['story-ui-card-dark'])
    // A later run that fails before it looks at any pair still leaves no earlier answer for the names it was given.
    expect(run(dir, ['compare-pictures', 'before', 'after', 'blocked.txt/out']).status).toBe(1)
    expect(required().some(r => r.unchanged)).toBe(false)
  })
})
