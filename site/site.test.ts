// The documentation site: what `npm run site:build` writes, what it refuses, and the workflows that run it. The test
// that builds the whole site takes pictures, so it needs a Chromium (PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH); without one
// it is skipped.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { build, checkSections } from './build.ts'
import { render, sectionsOf, siteLink, slug } from './markdown.ts'
import { README_PAGES } from './pages.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const cli = join(root, 'src/cli.ts')

const made: string[] = []
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'drawing-board-site-'))
  made.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** README.md's headings of level 1 to 3, read apart from the site's own parser. */
const headings = () => {
  let fenced = false
  return read('README.md')
    .split('\n')
    .flatMap(line => {
      if (/^\s*```/.test(line)) fenced = !fenced
      const heading = fenced ? null : /^(#{1,3}) (.+)$/.exec(line)
      return heading ? [{ depth: heading[1]!.length, text: heading[2]! }] : []
    })
}

/** A copy of what a build reads, with `readme` as its README.md. */
const repository = (readme: string) => {
  const dir = folder()
  cpSync(join(root, 'plugin'), join(dir, 'plugin'), { recursive: true })
  writeFileSync(join(dir, 'README.md'), readme)
  return dir
}

describe('a README section', () => {
  it('that no page lists fails the build, and nothing is written', () => {
    const dir = repository(`${read('README.md')}\n## A new section\n\nWords.\n`)
    const out = folder()
    writeFileSync(join(out, 'kept'), '')
    expect(() => build({ root: dir, out, cli })).toThrow(`README.md's section "A new section" is on no page`)
    expect(readdirSync(out)).toEqual(['kept'])
  })

  it('that a page lists and README.md lacks, or that is there twice, is refused', () => {
    const sections = sectionsOf(read('README.md'))
    expect(() => checkSections(sections)).not.toThrow()
    expect(() => checkSections(sections.filter(s => s.heading !== 'License'))).toThrow('site/pages.ts lists "License", which README.md does not have.')
    expect(() => checkSections([...sections, sections.at(-1)!])).toThrow('README.md has two sections "License".')
    expect(() => checkSections(sections, [...README_PAGES, { file: 'x.html', title: 'X', sections: ['License'] }])).toThrow('site/pages.ts lists "License" twice.')
  })

  it('is not made by a # inside a code block', () => {
    expect(sectionsOf('# A\n\n```bash\n# a comment\n```\n').map(s => s.heading)).toEqual(['A'])
  })
})

describe('the markdown', () => {
  const html = (source: string) => render(root, 'README.md', sectionsOf(source).flatMap(s => s.tokens))

  it('shows HTML written in it as text, and drops a comment', () => {
    for (const source of ['<img src=x onerror=alert(1)>', 'a <img src=x onerror=alert(1)> b', '"><script>alert(1)</script>', '<code><img src=x onerror=alert(1)></code>', '## <script>alert(1)</script>']) {
      expect(html(source), source).not.toMatch(/<(img|script)/)
    }
    expect(html('a <!-- hidden --> b')).not.toContain('hidden')
  })

  it('refuses a link that would not work or would run script, and an image', () => {
    for (const href of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', '/etc/passwd', '../outside', 'no-such-file.md', '#no-such-heading']) {
      expect(() => siteLink(root, 'README.md', href, new Map()), href).toThrow(`README.md links to ${href}`)
    }
    expect(() => html('![a](picture.png)')).toThrow('shows an image')
  })

  it('points a link at the page or the file it names', () => {
    const anchors = new Map([['license', 'project.html']])
    expect(siteLink(root, 'README.md', '#license', anchors)).toBe('project.html#license')
    expect(siteLink(root, 'README.md', 'LICENSE', anchors)).toBe('https://github.com/tinkerbench-studio/drawing-board/blob/main/LICENSE')
    expect(siteLink(root, 'plugin/skills/ux-picture/SKILL.md', '../../../README.md#license', anchors)).toBe('project.html#license')
  })
})

// Skipped with no Chromium named, as the other picture tests are.
describe.skipIf(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH === undefined)('the built site', () => {
  it('has a home page, the docs from README.md and each skill, and examples the CLI printed and drew', { timeout: 120000 }, () => {
    const out = folder()
    mkdirSync(join(out, 'stale'))
    build({ root, out, cli })
    const skills = readdirSync(join(root, 'plugin/skills'))
    const files = [...new Set([...README_PAGES.map(p => p.file), ...skills.map(s => `skill-${s}.html`), 'examples.html'])]
    expect(readdirSync(out).sort()).toEqual([...files, 'images', 'style.css'].sort())
    const pages = Object.fromEntries(files.map(file => [file, readFileSync(join(out, file), 'utf8')]))

    expect(pages['index.html']).toContain('<h1 id="drawing-board">drawing-board</h1>')
    const docs = README_PAGES.map(p => pages[p.file]).join('')
    expect(headings().length).toBeGreaterThan(20)
    for (const { depth, text } of headings()) expect(docs, text).toContain(`<h${depth} id="${slug(text)}">`)
    for (const skill of skills) {
      const title = /^# (.+)$/m.exec(read(`plugin/skills/${skill}/SKILL.md`))![1]!
      expect(pages[`skill-${skill}.html`], skill).toContain(`<h1 id="${slug(title)}">`)
    }

    const examples = pages['examples.html']!
    for (const printed of ['The design canvas snapshot is in step.', 'unlabelled-field', 'button: Save changes', '2 regions changed']) expect(examples, printed).toContain(printed)
    expect(examples).not.toContain(tmpdir())
    const images = [...examples.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]!)
    expect(images).toHaveLength(6)
    for (const image of images) expect(readFileSync(join(out, image)).subarray(1, 4).toString(), image).toBe('PNG')

    // Every link and picture of the site itself leads to a file it wrote.
    for (const [file, text] of Object.entries(pages))
      for (const [, target] of text.matchAll(/(?:href|src)="(?!https?:|mailto:)([^"#]+)/g)) expect(existsSync(join(out, target!)), `${file}: ${target}`).toBe(true)
  })
})

describe('the workflows', () => {
  it('npm run site:build builds the package, then the site from its CLI', () => {
    expect(JSON.parse(read('package.json')).scripts['site:build']).toBe('npm run build && node site/build.ts')
    expect(read('site/build.ts')).toContain("out: join(root, 'dist-site'), cli: join(root, 'dist/cli.js')")
  })

  it('CI builds the site on every pull request', () => {
    const ci = read('.github/workflows/ci.yml')
    expect(ci).toMatch(/^on:\n {2}pull_request:\n/m)
    expect(ci).toContain('- run: npm run site:build\n')
  })

  it('deploys the site by hand, and after the full release release.yml cuts', () => {
    const pages = read('.github/workflows/pages.yml')
    expect(pages).toMatch(/^ {2}workflow_dispatch:\n/m)
    expect(pages).toMatch(/^ {2}workflow_call:\n/m)
    expect(pages).toContain('run: npm run site:build\n')
    expect(pages).toMatch(/upload-pages-artifact@[0-9a-f]{40}.*\n {8}with:\n {10}path: dist-site\n/)
    expect(pages).toMatch(/needs: build\n[\s\S]*actions\/deploy-pages@[0-9a-f]{40}/)
    const release = read('.github/workflows/release.yml')
    expect(release).toContain('outputs:\n      version: ${{ steps.package.outputs.version }}\n')
    expect(release).toMatch(/\n {2}pages:\n {4}needs: dispatch\n {4}uses: \.\/\.github\/workflows\/pages\.yml\n {4}with:\n {6}ref: v\$\{\{ needs\.dispatch\.outputs\.version \}\}\n/)
  })
})
